<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Tests;

use OCA\LeiterrundeMessdienerplan\Controller\Api\LinksController;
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
use OCA\LeiterrundeMessdienerplan\Service\AnswerLinkService;
use OCA\Leiterrunde\Exception\ForbiddenException;
use OCA\Leiterrunde\Service\AuditService;
use OCA\Leiterrunde\Service\PermissionService;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\IDateTimeZone;
use OCP\IL10N;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\Mail\IEMailTemplate;
use OCP\Mail\IMailer;
use OCP\Mail\IMessage;
use OCP\Security\ICrypto;
use OCP\Security\ISecureRandom;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class AnswerLinkTest extends TestCase {
	private Invite $invite;
	private Period $period;
	private Server $lena;
	private array $saved = [];
	private array $mails = [];
	private bool $mailFails = false;
	private InviteMapper $invites;
	private PeriodMapper $periods;
	private ServerMapper $servers;

	protected function setUp(): void {
		$this->invite = new Invite();
		$this->invite->setId(5);
		$this->invite->setPeriodId(2);
		$this->invite->setPersonId(-7);
		$this->period = new Period();
		$this->period->setId(2);
		$this->period->setTitle('Advent');
		$this->period->setAnswerUntil(date('Y-m-d', time() + 5 * 86400));
		$this->lena = new Server();
		$this->lena->setId(7);
		$this->lena->setFirstName('Lena');
		$this->lena->setLastName('Muster');
		$this->lena->setEmail('eltern@example.org');
		$this->lena->setLocationIds('[3]');
		$find = static fn (int $id, object $x) => static fn (int $y) => $y === $id ? $x : throw new DoesNotExistException('');
		$this->invites = $this->createMock(InviteMapper::class);
		$this->invites->method('find')->willReturnCallback($find(5, $this->invite));
		$this->invites->method('findForPeriod')->willReturn([$this->invite]);
		$this->invites->method('update')->willReturnArgument(0);
		$this->periods = $this->createMock(PeriodMapper::class);
		$this->periods->method('find')->willReturnCallback($find(2, $this->period));
		$this->servers = $this->createMock(ServerMapper::class);
		$this->servers->method('find')->willReturnCallback($find(7, $this->lena));
		$this->servers->method('findAll')->willReturnCallback(fn () => [$this->lena]);
	}

	private function links(): AnswerLinkService {
		$services = $this->createMock(ServiceMapper::class);
		$soon = date('Y-m-d', time() + 9 * 86400);
		$services->method('findForPeriod')->willReturn(array_map(static function (array $x): Service {
			$s = new Service();
			$s->setId($x[0]);
			$s->setLocationId($x[1]);
			$s->setServiceDate($x[2]);
			return $s;
		}, [[11, 3, $soon], [12, 4, $soon], [13, 3, '2020-01-01'], [14, 3, $soon]]));
		$answers = $this->createMock(AvailabilityMapper::class);
		$old = new Availability();
		$old->setServiceId(14);
		$old->setState('no');
		$answers->method('findForPerson')->willReturn([$old]);
		$answers->method('upsert')->willReturnCallback(function (int $service, int $person, string $state, ?string $uid): Availability {
			$this->saved[] = [$service, $person, $state, $uid];
			return new Availability();
		});
		$crypto = $this->createMock(ICrypto::class);
		$crypto->method('calculateHMAC')->willReturnCallback(static fn (string $m) => hash_hmac('sha512', $m, 'secret', true));
		$random = $this->createMock(ISecureRandom::class);
		$random->method('generate')->willReturnCallback(static fn (int $n) => substr(bin2hex(random_bytes($n)), 0, $n));
		$urls = $this->createMock(IURLGenerator::class);
		$urls->method('linkToRouteAbsolute')->willReturnCallback(static fn (string $r, array $a) => $a['token']);
		$zone = $this->createMock(IDateTimeZone::class);
		$zone->method('getTimeZone')->willReturn(new \DateTimeZone('UTC'));
		return new AnswerLinkService($this->invites, $this->periods, $this->servers, $services, $answers, $crypto, $random, $urls, $zone);
	}

	public function testOnlyTheExactLinkWorksUntilItIsReplacedOrBlocked(): void {
		$links = $this->links();
		$token = $links->url($this->invite);
		$this->assertMatchesRegularExpression('/^5-[0-9a-f]{64}$/', $token);
		$this->assertSame($token, $links->url($this->invite));
		$this->assertSame($this->invite, $links->resolve($token));
		$last = substr($token, -1) === '0' ? '1' : '0';
		foreach (['', '5', '5-', substr($token, 0, -1) . $last, '6' . substr($token, 1), '05' . substr($token, 1), $token . "\n", strtoupper($token) . 'A', '5-' . str_repeat('0', 64)] as $wrong) {
			$this->assertNull($links->resolve($wrong), $wrong);
		}
		$links->renew($this->invite);
		$this->assertNull($links->resolve($token));
		$new = $links->url($this->invite);
		$this->assertNotNull($links->resolve($new));
		$links->block($this->invite);
		$this->assertNull($links->resolve($new));
		$this->assertStringNotContainsString('link', json_encode($this->invite));
	}

	public function testShowsAndSavesOnlyComingServicesOfTheOwnChurches(): void {
		$links = $this->links();
		$poll = $links->poll($this->invite);
		$this->assertSame([11, 14], array_map(static fn (Service $s) => $s->getId(), $poll['services']));
		$this->assertSame([14 => 'no'], $poll['answers']);
		$this->assertTrue($links->answer($this->invite, [11 => 'yes', 12 => 'yes', 13 => 'yes', 14 => 'no', 99 => 'yes']));
		$this->assertSame([[11, -7, 'yes', null]], $this->saved);
		$links->answer($this->invite, [11 => 'maybe', 14 => ['yes']]);
		$this->assertCount(1, $this->saved);
	}

	public function testStopsAfterTheDeadline(): void {
		$links = $this->links();
		$over = [
			fn () => $this->period->setAnswerUntil(date('Y-m-d', time() - 2 * 86400)),
			fn () => $this->period->setAnswerUntil(null),
			fn () => $this->period->setStatus(Period::STATUS_CLOSED),
			fn () => $this->lena->setActive(false),
		];
		foreach ($over as $change) {
			$this->setUp();
			$links = $this->links();
			$this->assertNotNull($links->poll($this->invite));
			$change();
			$this->assertNull($links->poll($this->invite));
			$this->assertFalse($links->answer($this->invite, [11 => 'yes']));
		}
		$this->assertSame([], $this->saved);
	}

	private function controller(bool $allowed = true): LinksController {
		$perm = $this->createMock(PermissionService::class);
		$perm->expects($this->once())->method('require')->with('messdiener.manage')->willReturnCallback(static function () use ($allowed): void {
			if (!$allowed) {
				throw new ForbiddenException('No permission');
			}
		});
		$message = $this->createMock(IMessage::class);
		$message->method('setTo')->willReturnCallback(function (array $to): void {
			$this->mails[] = $to;
		});
		$mailer = $this->createMock(IMailer::class);
		$mailer->method('validateMailAddress')->willReturnCallback(static fn (string $m) => str_contains($m, '@'));
		$mailer->method('createEMailTemplate')->willReturn($this->createStub(IEMailTemplate::class));
		$mailer->method('createMessage')->willReturn($message);
		$mailer->method('send')->willReturnCallback(fn () => $this->mailFails ? throw new \Exception('eltern@example.org refused') : []);
		$log = $this->createMock(LoggerInterface::class);
		$log->method('error')->willReturnCallback(function (string $m): void {
			$this->assertStringNotContainsString('@', $m);
		});
		return new LinksController($this->createStub(IRequest::class), $log, $perm, $this->periods, $this->invites, $this->servers,
			$this->links(), $mailer, $this->createStub(IL10N::class), $this->createStub(AuditService::class));
	}

	public function testSendsToTheStoredAddressWithoutShowingIt(): void {
		$this->assertSame(['sent' => [5], 'failed' => []], $this->controller()->send(2, [5, 5])->getData());
		$this->assertSame([['eltern@example.org']], $this->mails);
		$list = $this->controller()->index(2)->getData();
		$this->assertSame(['active', true], [$list[0]['status'], $list[0]['has_email']]);
		$this->assertStringNotContainsString('eltern', json_encode($list));
		$this->assertStringNotContainsString($this->invite->getLinkKey(), json_encode($list));
	}

	public function testDoesNotSendToBlockedInactiveOrAddresslessChildren(): void {
		foreach ([fn () => $this->invite->setLinkKey(''), fn () => $this->lena->setActive(false), fn () => $this->lena->setEmail(null)] as $change) {
			$this->setUp();
			$change();
			$this->assertSame([5], $this->controller()->send(2, [5])->getData()['failed']);
		}
		$this->setUp();
		$this->mailFails = true;
		$this->assertSame([5], $this->controller()->send(2, [5])->getData()['failed']);
		$this->assertNull($this->invite->getLinkSentAt());
	}

	public function testLinksNeedRightDeadlineAndAChildOfThePeriod(): void {
		foreach (['index' => [2], 'create' => [2, 5], 'block' => [2, 5], 'send' => [2, [5]]] as $method => $args) {
			$this->assertSame(403, $this->controller(false)->$method(...$args)->getStatus());
		}
		$this->assertSame(422, $this->controller()->send(2, range(1, 11))->getStatus());
		$this->invite->setPeriodId(3);
		$this->assertSame(404, $this->controller()->create(2, 5)->getStatus());
		$this->invite->setPeriodId(2);
		$this->invite->setPersonId(7);
		$this->assertSame(404, $this->controller()->create(2, 5)->getStatus());
		$this->invite->setPersonId(-7);
		$this->period->setAnswerUntil(null);
		$this->assertSame(422, $this->controller()->create(2, 5)->getStatus());
		$this->assertSame(422, $this->controller()->send(2, [5])->getStatus());
		$this->assertNull($this->invite->getLinkKey());
		$this->assertSame([], $this->mails);
	}
}
