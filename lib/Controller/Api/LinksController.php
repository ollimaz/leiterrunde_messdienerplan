<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Controller\Api;

use OCA\Leiterrunde\AppInfo\Application;
use OCA\Leiterrunde\Controller\Api\ApiController;
use OCA\Leiterrunde\Exception\ApiException;
use OCA\Leiterrunde\Service\AuditService;
use OCA\Leiterrunde\Service\PermissionService;
use OCA\LeiterrundeMessdienerplan\Db\Invite;
use OCA\LeiterrundeMessdienerplan\Db\InviteMapper;
use OCA\LeiterrundeMessdienerplan\Db\Period;
use OCA\LeiterrundeMessdienerplan\Db\PeriodMapper;
use OCA\LeiterrundeMessdienerplan\Db\Server;
use OCA\LeiterrundeMessdienerplan\Db\ServerMapper;
use OCA\LeiterrundeMessdienerplan\Service\AnswerLinkService;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IL10N;
use OCP\IRequest;
use OCP\Mail\IMailer;
use Psr\Log\LoggerInterface;

/** Personal links of the invited children. Planners never see the email addresses. */
class LinksController extends ApiController {
	/** Emails in one request, so that it never runs too long; the page sends the next ones itself. */
	private const MAX_MAILS = 10;

	public function __construct(
		IRequest $request,
		private LoggerInterface $log,
		private PermissionService $perm,
		private PeriodMapper $periods,
		private InviteMapper $invites,
		private ServerMapper $servers,
		private AnswerLinkService $links,
		private IMailer $mailer,
		private IL10N $l,
		private AuditService $audit,
	) {
		parent::__construct(Application::APP_ID, $request, $log);
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function index(int $id): JSONResponse {
		return $this->wrap(function () use ($id) {
			$this->perm->require('messdiener.manage');
			$servers = [];
			foreach ($this->servers->findAll() as $s) {
				$servers[$s->participantId()] = $s;
			}
			$out = [];
			foreach ($this->invites->findForPeriod($id) as $i) {
				$s = $servers[$i->getPersonId()] ?? null;
				if ($s !== null) {
					$out[] = ['invite_id' => $i->getId(), 'person_id' => $i->getPersonId(), 'status' => AnswerLinkService::status($i),
						'sent_at' => $i->getLinkSentAt(), 'has_email' => $s->getActive() && (string)$s->getEmail() !== ''];
				}
			}
			return $out;
		});
	}

	/** Address of the link to copy it; $renew replaces it, the old one stops working. */
	#[NoAdminRequired]
	public function create(int $id, int $invite_id, bool $renew = false): JSONResponse {
		return $this->wrap(function () use ($id, $invite_id, $renew) {
			$this->perm->require('messdiener.manage');
			$this->openPeriod($id);
			$i = $this->invite($id, $invite_id);
			if ($renew) {
				$this->links->renew($i);
				$this->audit->diff('md_link', $invite_id, null, ['_action' => 'renewed']);
			}
			return ['url' => $this->links->url($i)];
		});
	}

	#[NoAdminRequired]
	public function block(int $id, int $invite_id): JSONResponse {
		return $this->wrap(function () use ($id, $invite_id) {
			$this->perm->require('messdiener.manage');
			$this->links->block($this->invite($id, $invite_id));
			$this->audit->diff('md_link', $invite_id, null, ['_action' => 'blocked']);
			return ['ok' => true];
		});
	}

	/** @param int[] $invite_ids */
	#[NoAdminRequired]
	public function send(int $id, array $invite_ids): JSONResponse {
		return $this->wrap(function () use ($id, $invite_ids) {
			$this->perm->require('messdiener.manage');
			$period = $this->openPeriod($id);
			if (count($invite_ids) > self::MAX_MAILS) {
				throw new ApiException('Too many emails at once', 422);
			}
			$invites = array_map(fn ($x) => $this->invite($id, (int)$x), array_values(array_unique($invite_ids)));
			$result = ['sent' => [], 'failed' => []];
			foreach ($invites as $i) {
				$ok = $this->mail($period, $i, $this->servers->find(-$i->getPersonId()));
				$result[$ok ? 'sent' : 'failed'][] = $i->getId();
			}
			return $result;
		});
	}

	private function mail(Period $period, Invite $i, Server $s): bool {
		$to = (string)$s->getEmail();
		if (AnswerLinkService::status($i) === 'blocked' || !$s->getActive() || !$this->mailer->validateMailAddress($to)) {
			return false;
		}
		$name = $s->getFirstName();
		$until = (string)$this->l->l('date', new \DateTime((string)$period->getAnswerUntil()), ['width' => 'full']);
		try {
			$url = $this->links->url($i);
			$mail = $this->mailer->createEMailTemplate('leiterrunde_messdienerplan.answer');
			$mail->setSubject($this->l->t('Altar server plan: when does %s have time?', [$name]));
			$mail->addHeader();
			$mail->addHeading($this->l->t('When does %s have time?', [$name]));
			$mail->addBodyText($this->l->t('We are planning the altar servers for “%s”. Please tell us with one click per service whether %s can serve. You do not need an account.', [$period->getTitle(), $name]));
			$mail->addBodyText($this->l->t('You can answer and change your answers until %s.', [$until]));
			$mail->addBodyButton($this->l->t('Answer now'), $url);
			$mail->addBodyText($this->l->t('This link belongs to %s only. Whoever has it can change these answers, so please do not post it in groups.', [$name]));
			$mail->addFooter();
			$message = $this->mailer->createMessage();
			$message->setTo([$to]);
			$message->useTemplate($mail);
			if ($this->mailer->send($message) !== []) {
				return false;
			}
		} catch (\Throwable $e) {
			// The message of the mail server can contain the address, so only the kind of error is logged.
			$this->log->error('Messdienerplan: email with the link of invite ' . $i->getId() . ' failed: ' . get_class($e));
			return false;
		}
		$this->links->markSent($i);
		$this->audit->diff('md_link', $i->getId(), null, ['_action' => 'sent']);
		return true;
	}

	private function openPeriod(int $id): Period {
		$p = $this->periods->find($id);
		if (!$this->links->acceptsAnswers($p)) {
			throw new ApiException('Set a deadline first that is not over. The poll must be open.', 422);
		}
		return $p;
	}

	/** Links are only for children of our own list; everybody else answers with their account. */
	private function invite(int $periodId, int $id): Invite {
		$i = $this->invites->find($id);
		if ($i->getPeriodId() !== $periodId || $i->getPersonId() >= 0) {
			throw new ApiException('Not found', 404);
		}
		return $i;
	}
}
