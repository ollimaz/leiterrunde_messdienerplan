<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Controller;

use OCA\LeiterrundeMessdienerplan\AppInfo\Application;
use OCA\LeiterrundeMessdienerplan\Db\LocationMapper;
use OCA\LeiterrundeMessdienerplan\Service\AnswerLinkService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\AnonRateLimit;
use OCP\AppFramework\Http\Attribute\BruteForceProtection;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\RedirectResponse;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IRequest;
use OCP\IURLGenerator;

/**
 * Page of a personal link, without a login. It works without JavaScript and only shows
 * the first name and the services at the child's own locations.
 * No CSRF token is needed: whoever knows the secret link may answer, nobody else can.
 */
class AnswerController extends Controller {
	private const ACTION = 'leiterrunde_messdienerplan_answer';

	public function __construct(
		IRequest $request,
		private AnswerLinkService $links,
		private LocationMapper $locations,
		private IURLGenerator $urls,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[PublicPage]
	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[BruteForceProtection(action: self::ACTION)]
	#[AnonRateLimit(limit: 120, period: 60)]
	public function show(string $token, string $saved = ''): Response {
		$invite = $this->links->resolve($token);
		if ($invite === null) {
			return $this->unknown();
		}
		$poll = $this->links->poll($invite);
		if ($poll === null) {
			return $this->page(['state' => 'over'], Http::STATUS_GONE);
		}
		$names = [];
		foreach ($this->locations->findAll() as $l) {
			$names[$l->getId()] = $l->getName();
		}
		return $this->page([
			'state' => 'open',
			'saved' => $saved === '1',
			'name' => $poll['server']->getFirstName(),
			'period' => $poll['period']->getTitle(),
			'until' => $poll['period']->getAnswerUntil(),
			'services' => $poll['services'],
			'answers' => $poll['answers'],
			'locations' => $names,
			'action' => $this->urls->linkToRoute(Application::APP_ID . '.answer.save', ['token' => $token]),
		]);
	}

	#[PublicPage]
	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[BruteForceProtection(action: self::ACTION)]
	#[AnonRateLimit(limit: 60, period: 60)]
	public function save(string $token, array $answer = []): Response {
		$invite = $this->links->resolve($token);
		if ($invite === null) {
			return $this->unknown();
		}
		if (!$this->links->answer($invite, $answer)) {
			return $this->page(['state' => 'over'], Http::STATUS_GONE);
		}
		return new RedirectResponse($this->urls->linkToRoute(Application::APP_ID . '.answer.show', ['token' => $token, 'saved' => '1']));
	}

	private function unknown(): Response {
		$response = $this->page(['state' => 'unknown'], Http::STATUS_NOT_FOUND);
		$response->throttle(['action' => self::ACTION]);
		return $response;
	}

	private function page(array $params, int $status = Http::STATUS_OK): TemplateResponse {
		$response = new TemplateResponse(Application::APP_ID, 'answer', $params, TemplateResponse::RENDER_AS_BLANK, $status);
		$response->addHeader('Cache-Control', 'no-store');
		$response->addHeader('Referrer-Policy', 'no-referrer');
		$response->addHeader('X-Robots-Tag', 'noindex, nofollow');
		return $response;
	}
}
