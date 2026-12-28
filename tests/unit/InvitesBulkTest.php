<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Tests;

use OCA\Leiterrunde\Db\Person;
use OCA\Leiterrunde\Db\PersonMapper;
use OCA\Leiterrunde\Exception\ForbiddenException;
use OCA\Leiterrunde\Service\AuditService;
use OCA\Leiterrunde\Service\PermissionService;
use OCA\LeiterrundeMessdienerplan\Controller\Api\PeriodsController;
use OCA\LeiterrundeMessdienerplan\Db\AssignmentMapper;
use OCA\LeiterrundeMessdienerplan\Db\AvailabilityMapper;
use OCA\LeiterrundeMessdienerplan\Db\Invite;
use OCA\LeiterrundeMessdienerplan\Db\InviteMapper;
use OCA\LeiterrundeMessdienerplan\Db\Period;
use OCA\LeiterrundeMessdienerplan\Db\PeriodMapper;
use OCA\LeiterrundeMessdienerplan\Db\Server;
use OCA\LeiterrundeMessdienerplan\Db\ServerMapper;
use OCA\LeiterrundeMessdienerplan\Db\Service;
use OCA\LeiterrundeMessdienerplan\Db\ServiceMapper;
use OCA\LeiterrundeMessdienerplan\Service\AssignmentService;
use OCA\LeiterrundeMessdienerplan\Service\ParticipantService;
use OCP\IRequest;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class InvitesBulkTest extends TestCase {
	/** @var int[] person ids that got a new invite */
	private array $inserted = [];

	private function person(int $id, string $status, ?string $location): Person {
		$p = new Person();
		$p->setId($id);
		$p->setStatus($status);
		$p->setCustomFields(json_encode($location === null ? [] : ['messdiener_location' => $location]));
		return $p;
	}

	/**
	 * @param Person[] $persons
	 * @param int[] $alreadyInvited
	 * @param Server[] $servers
	 */
	private function controller(array $persons, array $alreadyInvited = [], bool $allowed = true, array $servers = [], array $serviceLocations = []): PeriodsController {
		$this->inserted = [];
		$perm = $this->createMock(PermissionService::class);
		$perm->expects($this->once())->method('require')->with('messdiener.manage')->willReturnCallback(static function () use ($allowed): void {
			if (!$allowed) {
				throw new ForbiddenException('No permission');
			}
		});
		$periods = $this->createMock(PeriodMapper::class);
		$periods->method('find')->willReturn(new Period());
		// Same rule as PersonMapper::findAll(): activeOnly leaves out inactive and former people.
		$personMapper = $this->createMock(PersonMapper::class);
		$personMapper->method('findAll')->willReturnCallback(static fn (?string $search = null, ?string $status = null, int $limit = 500, int $offset = 0, bool $activeOnly = false) => array_values(array_filter(
			$persons,
			static fn (Person $p) => !$activeOnly || !in_array($p->getStatus(), ['ehemalig', 'inaktiv'], true),
		)));
		$serverMapper = $this->createMock(ServerMapper::class);
		$serverMapper->method('findAll')->willReturnCallback(static fn (bool $onlyActive = false) => array_values(array_filter($servers, static fn (Server $s) => !$onlyActive || $s->getActive())));
		$serviceMapper = $this->createStub(ServiceMapper::class);
		$serviceMapper->method('findForPeriod')->willReturn(array_map(static function (int $location): Service {
			$s = new Service();
			$s->setLocationId($location);
			return $s;
		}, $serviceLocations));
		$invites = $this->createMock(InviteMapper::class);
		$invites->method('findForPerson')->willReturnCallback(static fn (int $periodId, int $personId) => in_array($personId, $alreadyInvited, true) ? new Invite() : null);
		$invites->method('insert')->willReturnCallback(function (Invite $i): Invite {
			$this->assertSame(5, $i->getPeriodId());
			$this->inserted[] = $i->getPersonId();
			return $i;
		});
		$invites->expects($this->never())->method('delete');
		return new PeriodsController(
			$this->createStub(IRequest::class), $this->createStub(LoggerInterface::class), $perm, $periods,
			$serviceMapper, $invites, $this->createStub(AvailabilityMapper::class),
			$this->createStub(AssignmentMapper::class), new ParticipantService($personMapper, $serverMapper), $this->createStub(AssignmentService::class),
			$this->createStub(AuditService::class),
		);
	}

	public function testInvitesOnlyActivePeopleWithLocation(): void {
		$c = $this->controller([
			$this->person(1, 'aktiv', '3'),
			$this->person(2, 'inaktiv', '3'),
			$this->person(3, 'ehemalig', '3'),
			$this->person(4, 'aktiv', null),
			$this->person(5, 'nwl', '3'),
		]);
		$this->assertSame(['invited' => 2, 'candidates' => 2], $c->invitesBulk(5, true)->getData());
		$this->assertSame([1, 5], $this->inserted);
	}

	public function testKeepsAlreadyInvitedPeopleAndCountsOnlyNewOnes(): void {
		$c = $this->controller([$this->person(1, 'aktiv', '3'), $this->person(2, 'aktiv', '3')], [1]);
		$this->assertSame(['invited' => 1, 'candidates' => 2], $c->invitesBulk(5, true)->getData());
		$this->assertSame([2], $this->inserted);
	}

	public function testInvitesNobodyWithoutAllFlag(): void {
		$c = $this->controller([$this->person(1, 'aktiv', '3')]);
		$this->assertSame(['invited' => 0, 'candidates' => 0], $c->invitesBulk(5)->getData());
		$this->assertSame([], $this->inserted);
	}

	private function server(int $id, array $locations, bool $active = true): Server {
		$s = new Server();
		$s->setId($id);
		$s->setLocationIds(json_encode($locations));
		$s->setActive($active);
		return $s;
	}

	public function testInvitesAltarServersOfOurOwnListWithNegativeIds(): void {
		$servers = [$this->server(1, [3]), $this->server(2, [4, 3]), $this->server(3, [4]), $this->server(4, [3], false)];
		$c = $this->controller([$this->person(1, 'aktiv', '3')], [], true, $servers);
		$this->assertSame(['invited' => 4, 'candidates' => 4], $c->invitesBulk(5, true)->getData());
		$this->assertSame([1, -1, -2, -3], $this->inserted);

		$c = $this->controller([$this->person(1, 'aktiv', '3'), $this->person(2, 'aktiv', '4')], [], true, $servers);
		$c->invitesBulk(5, true, 3);
		$this->assertSame([1, -1, -2], $this->inserted);

		// Without a chosen location, only the locations with a service in this period count.
		$c = $this->controller([$this->person(2, 'aktiv', '4')], [], true, $servers, [3, 3]);
		$c->invitesBulk(5, true);
		$this->assertSame([-1, -2], $this->inserted);
	}

	public function testRequiresManageRight(): void {
		$c = $this->controller([$this->person(1, 'aktiv', '3')], [], false);
		$this->assertSame(403, $c->invitesBulk(5, true)->getStatus());
		$this->assertSame([], $this->inserted);
	}
}
