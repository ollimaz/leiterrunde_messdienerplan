<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Service;

use OCA\LeiterrundeMessdienerplan\AppInfo\Application;
use OCA\LeiterrundeMessdienerplan\Db\Availability;
use OCA\LeiterrundeMessdienerplan\Db\AvailabilityMapper;
use OCA\LeiterrundeMessdienerplan\Db\Invite;
use OCA\LeiterrundeMessdienerplan\Db\InviteMapper;
use OCA\LeiterrundeMessdienerplan\Db\Period;
use OCA\LeiterrundeMessdienerplan\Db\PeriodMapper;
use OCA\LeiterrundeMessdienerplan\Db\Server;
use OCA\LeiterrundeMessdienerplan\Db\ServerMapper;
use OCA\LeiterrundeMessdienerplan\Db\Service;
use OCA\LeiterrundeMessdienerplan\Db\ServiceMapper;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\IDateTimeZone;
use OCP\IURLGenerator;
use OCP\Security\ICrypto;
use OCP\Security\ISecureRandom;

/**
 * Personal links with which a child of our own list answers the poll of one period without an account.
 *
 * A link is "<invite id>-<signature>". The signature is made with the secret of this Nextcloud from
 * the id and a random key of the invite. So a link cannot be guessed, a copy of the database alone
 * does not contain working links, and a new key makes the old link invalid.
 */
class AnswerLinkService {
	public function __construct(
		private InviteMapper $invites,
		private PeriodMapper $periods,
		private ServerMapper $servers,
		private ServiceMapper $services,
		private AvailabilityMapper $answers,
		private ICrypto $crypto,
		private ISecureRandom $random,
		private IURLGenerator $urls,
		private IDateTimeZone $timeZone,
	) {
	}

	public static function status(Invite $i): string {
		return match ($i->getLinkKey()) {
			null => 'none',
			'' => 'blocked',
			default => 'active',
		};
	}

	/** Address of the link; it is created if there is none yet. */
	public function url(Invite $i): string {
		if (self::status($i) !== 'active') {
			$this->renew($i);
		}
		return $this->urls->linkToRouteAbsolute(Application::APP_ID . '.answer.show', ['token' => $i->getId() . '-' . $this->sign($i)]);
	}

	public function renew(Invite $i): void {
		$i->setLinkKey($this->random->generate(32, ISecureRandom::CHAR_ALPHANUMERIC));
		$i->setLinkSentAt(null);
		$this->invites->update($i);
	}

	public function block(Invite $i): void {
		$i->setLinkKey('');
		$i->setLinkSentAt(null);
		$this->invites->update($i);
	}

	public function markSent(Invite $i): void {
		$i->setLinkSentAt(time());
		$this->invites->update($i);
	}

	/** The invite of a valid link, or null if the link is wrong, blocked or replaced. */
	public function resolve(string $token): ?Invite {
		if (preg_match('/^([1-9]\d{0,17})-([0-9a-f]{64})$/D', $token, $m) !== 1) {
			return null;
		}
		try {
			$i = $this->invites->find((int)$m[1]);
		} catch (DoesNotExistException) {
			return null;
		}
		return self::status($i) === 'active' && hash_equals($this->sign($i), $m[2]) ? $i : null;
	}

	public function acceptsAnswers(Period $p): bool {
		return $p->getStatus() === Period::STATUS_OPEN && $p->getAnswerUntil() !== null && $this->today() <= $p->getAnswerUntil();
	}

	/**
	 * What the page of a link shows, or null once it is over.
	 * @return ?array{period: Period, server: Server, services: Service[], answers: array<int, string>}
	 */
	public function poll(Invite $i): ?array {
		try {
			$period = $this->periods->find($i->getPeriodId());
			$server = $this->servers->find(-$i->getPersonId());
		} catch (DoesNotExistException) {
			return null;
		}
		if (!$server->getActive() || !$this->acceptsAnswers($period)) {
			return null;
		}
		$today = $this->today();
		$services = array_values(array_filter(
			$this->services->findForPeriod($period->getId()),
			static fn (Service $s) => $s->getServiceDate() >= $today && in_array($s->getLocationId(), $server->locations(), true),
		));
		$answers = [];
		foreach ($this->answers->findForPerson($i->getPersonId(), array_map(static fn (Service $s) => $s->getId(), $services)) as $a) {
			$answers[$a->getServiceId()] = $a->getState();
		}
		return ['period' => $period, 'server' => $server, 'services' => $services, 'answers' => $answers];
	}

	/**
	 * Saves the answers to services that the page shows and ignores everything else.
	 * @return bool false once the link is over
	 */
	public function answer(Invite $i, array $answers): bool {
		$poll = $this->poll($i);
		if ($poll === null) {
			return false;
		}
		foreach ($poll['services'] as $s) {
			$state = $answers[$s->getId()] ?? null;
			if (in_array($state, [Availability::STATE_YES, Availability::STATE_NO], true) && $state !== ($poll['answers'][$s->getId()] ?? null)) {
				$this->answers->upsert($s->getId(), $i->getPersonId(), $state, null);
			}
		}
		return true;
	}

	private function today(): string {
		return (new \DateTimeImmutable('now', $this->timeZone->getTimeZone()))->format('Y-m-d');
	}

	private function sign(Invite $i): string {
		$message = Application::APP_ID . ':answer:' . $i->getId() . ':' . $i->getLinkKey();
		return hash('sha256', $this->crypto->calculateHMAC($message));
	}
}
