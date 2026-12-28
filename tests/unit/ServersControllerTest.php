<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Tests;

use OCA\Leiterrunde\Db\PersonMapper;
use OCA\Leiterrunde\Exception\ForbiddenException;
use OCA\Leiterrunde\Service\AuditService;
use OCA\Leiterrunde\Service\PermissionService;
use OCA\LeiterrundeMessdienerplan\Controller\Api\ServersController;
use OCA\LeiterrundeMessdienerplan\Db\AssignmentMapper;
use OCA\LeiterrundeMessdienerplan\Db\AvailabilityMapper;
use OCA\LeiterrundeMessdienerplan\Db\Course;
use OCA\LeiterrundeMessdienerplan\Db\CourseMapper;
use OCA\LeiterrundeMessdienerplan\Db\InviteMapper;
use OCA\LeiterrundeMessdienerplan\Db\Location;
use OCA\LeiterrundeMessdienerplan\Db\LocationMapper;
use OCA\LeiterrundeMessdienerplan\Db\Server;
use OCA\LeiterrundeMessdienerplan\Db\ServerMapper;
use OCA\LeiterrundeMessdienerplan\Db\Stamp;
use OCA\LeiterrundeMessdienerplan\Db\StampMapper;
use OCA\LeiterrundeMessdienerplan\Service\ParticipantService;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\IDBConnection;
use OCP\IRequest;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class ServersControllerTest extends TestCase {
	private array $writes = [];
	private array $removed = [];
	private array $audited = [];

	private function lena(): Server {
		$s = new Server();
		$s->setId(7);
		$s->setFirstName('Lena');
		$s->setLastName('Muster');
		$s->setBirthdate('2015-04-01');
		$s->setPhone('0123');
		$s->setLocationIds('[3,4]');
		return $s;
	}

	/** @param string[] $caps rights of the caller */
	private function controller(array $caps = ['messdiener.children'], array $params = []): ServersController {
		$this->writes = $this->removed = $this->audited = [];
		$perm = $this->createMock(PermissionService::class);
		$perm->expects($this->once())->method('require')->willReturnCallback(static function (string $cap) use ($caps): void {
			if (!in_array($cap, $caps, true)) {
				throw new ForbiddenException('No permission');
			}
		});
		$mapper = $this->createMock(ServerMapper::class);
		$mapper->method('find')->willReturnCallback(fn (int $id) => $id === 7 ? $this->lena() : throw new DoesNotExistException(''));
		$mapper->method('findAll')->willReturnCallback(fn () => [$this->lena()]);
		foreach (['insert', 'update', 'delete'] as $op) {
			$mapper->method($op)->willReturnCallback(function (Server $s) use ($op): Server {
				$this->writes[] = $op;
				$s->setId($s->getId() ?? 8);
				return $s;
			});
		}
		$locations = $this->createMock(LocationMapper::class);
		$locations->method('find')->willReturnCallback(static function (int $id): Location {
			if ($id > 9) {
				throw new DoesNotExistException('');
			}
			$l = new Location();
			$l->setId($id);
			return $l;
		});
		$cleaned = [];
		foreach ([InviteMapper::class, AvailabilityMapper::class, AssignmentMapper::class] as $class) {
			$m = $this->createMock($class);
			$m->method('deleteForPerson')->willReturnCallback(function (int $id): void {
				$this->removed[] = $id;
			});
			$cleaned[] = $m;
		}
		$stamps = $this->createMock(StampMapper::class);
		$stamps->method('deleteForServer')->willReturnCallback(function (int $id): void {
			$this->removed[] = 'stamps ' . $id;
		});
		$stamps->method('findOne')->willReturnCallback(static fn (int $server, int $course) => $server === 7 && $course === 3 ? new Stamp() : null);
		$stamps->method('insert')->willReturnCallback(function (Stamp $s): Stamp {
			$this->writes[] = 'stamp ' . $s->getServerId() . ' ' . $s->getCourseId() . ' ' . $s->getStampDate();
			return $s;
		});
		$courses = $this->createMock(CourseMapper::class);
		$incense = new Course();
		$incense->setId(3);
		$incense->setName('Weihrauch');
		$courses->method('findAll')->willReturn([$incense]);
		$courses->method('insert')->willReturnCallback(function (Course $c): Course {
			$this->writes[] = 'course ' . $c->getName();
			$c->setId(4);
			return $c;
		});
		$db = $this->createMock(IDBConnection::class);
		foreach (['beginTransaction', 'commit', 'rollBack'] as $op) {
			$db->method($op)->willReturnCallback(function () use ($op): void {
				$this->writes[] = $op;
			});
		}
		$audit = $this->createMock(AuditService::class);
		$audit->method('diff')->willReturnCallback(function (string $type, int $id, ?array $before, array $after): void {
			$this->audited[] = [$type, $before, $after];
		});
		$request = $this->createStub(IRequest::class);
		$request->method('getParams')->willReturn($params);
		return new ServersController(
			$request, $this->createStub(LoggerInterface::class), $perm, $mapper, $locations, ...$cleaned,
			...[$stamps, $courses, $db, new ParticipantService($this->createStub(PersonMapper::class), $mapper), $audit],
		);
	}

	public function testCreatesForSeveralLocations(): void {
		$r = $this->controller()->create(' Tom ', 'Beispiel', [3, '4', 3], '', '', ' eltern@example.org ');
		$this->assertSame(201, $r->getStatus());
		$this->assertSame([3, 4], $r->getData()['location_ids']);
		$this->assertSame('Tom', $r->getData()['first_name']);
		$this->assertSame('eltern@example.org', $r->getData()['email']);
		$this->assertNull($r->getData()['birthdate']);
		$this->assertSame(-8, $r->getData()['participant_id']);
	}

	public function testRejectsInvalidInput(): void {
		$cases = [
			[422, ['', 'X', [3]]], [422, ['A', 'X', []]], [404, ['A', 'X', [99]]], [422, ['A', 'X', ['3 OR 1']]],
			[422, ['A', 'X', [3], '2015-02-31']], [422, ['A', 'X', [3], '2999-01-01']], [422, ['A', 'X', [3], null, null, 'keine-adresse']],
			[422, ['lena', 'MUSTER', [3], '2015-04-01']], // already in the list
		];
		foreach ($cases as [$status, $args]) {
			$this->assertSame($status, $this->controller()->create(...$args)->getStatus());
			$this->assertSame([], $this->writes);
		}
	}

	public function testUpdateChangesOnlyWhatWasSent(): void {
		$r = $this->controller(params: ['id' => 7, 'active' => false])->update(7, active: false)->getData();
		$this->assertFalse($r['active']);
		$this->assertSame(['Lena', '0123', [3, 4]], [$r['first_name'], $r['phone'], $r['location_ids']]);
		$r = $this->controller(params: ['id' => 7, 'phone' => null])->update(7)->getData();
		$this->assertNull($r['phone']);
	}

	public function testDeleteRemovesInvitesAnswersDutiesAndStamps(): void {
		$this->assertSame(200, $this->controller()->destroy(7)->getStatus());
		$this->assertSame([-7, -7, -7, 'stamps 7'], $this->removed);
		$this->assertSame(['delete'], $this->writes);
	}

	public function testChangeLogHoldsNoPersonalData(): void {
		$this->controller(params: ['phone' => '999'])->update(7, phone: '999');
		$this->assertSame([['md_server', null, ['_action' => 'updated']]], $this->audited);
	}

	public function testPlannersOnlyGetNamesAndLocations(): void {
		$planner = ['messdiener.manage', 'messdiener.read'];
		$this->assertSame([['id' => -7, 'first_name' => 'Lena', 'last_name' => 'Muster', 'location_ids' => [3, 4], 'server' => true]],
			$this->controller($planner)->options()->getData());
		$this->assertSame(403, $this->controller($planner)->index()->getStatus());
		$this->assertSame(403, $this->controller($planner)->show(7)->getStatus());
		$this->assertSame(403, $this->controller($planner)->create('A', 'B', [3])->getStatus());
		$this->assertSame(403, $this->controller($planner)->update(7)->getStatus());
		$this->assertSame(403, $this->controller($planner)->destroy(7)->getStatus());
		$this->assertSame([], $this->writes);
	}

	public function testShortNameForReaders(): void {
		$mapper = $this->createStub(ServerMapper::class);
		$mapper->method('find')->willReturn($this->lena());
		$p = new ParticipantService($this->createStub(PersonMapper::class), $mapper);
		$this->assertSame('Lena M.', $p->name(-7, true));
		$this->assertSame('Muster, Lena', $p->name(-7));
	}

	public function testImportsChildrenWithStamps(): void {
		$tom = ['first_name' => 'Tom', 'last_name' => 'Beispiel', 'birthdate' => null, 'location_ids' => [3], 'stamps' => [[0, '2025-01-01'], [1, '2025-02-02']]];
		$r = $this->controller()->import([$tom, ['id' => 7, 'stamps' => [[0, '2025-01-01'], [1, '2025-01-01']]]], [['name' => 'weihrauch'], ['name' => 'Lektoren']]);
		$this->assertSame(['created' => 1, 'stamps' => 3], $r->getData());
		// Lena has the first stamp already, it keeps its date
		$this->assertSame(['beginTransaction', 'course Lektoren', 'insert', 'stamp 8 3 2025-01-01', 'stamp 8 4 2025-02-02', 'stamp 7 4 2025-01-01', 'commit'], $this->writes);
		$this->assertStringNotContainsString('Tom', json_encode($this->audited));
	}

	public function testImportIsAllOrNothing(): void {
		$tom = ['first_name' => 'Tom', 'last_name' => 'Beispiel', 'location_ids' => [3]];
		$cases = [
			[[$tom, ['last_name' => 'Ohne', 'location_ids' => [3]]], 422],
			[[$tom, ['first_name' => 'Ohne', 'last_name' => 'Ort']], 422],
			[[$tom, $tom], 422],
			[[$tom, ['id' => 99]], 404],
			[[$tom, ['id' => 7, 'stamps' => [[5, '2025-01-01']]]], 422],
			[[$tom, ['id' => 7, 'stamps' => [[0, '2999-01-01']]]], 422],
		];
		foreach ($cases as [$children, $status]) {
			$this->assertSame($status, $this->controller()->import($children, [['name' => 'Weihrauch']])->getStatus());
			$this->assertSame('rollBack', end($this->writes));
			$this->assertNotContains('commit', $this->writes);
		}
		$this->assertSame(422, $this->controller()->import([])->getStatus());
		$this->assertSame(422, $this->controller()->import(array_fill(0, 501, $tom))->getStatus());
		$this->assertSame([], $this->writes);
		$this->assertSame(403, $this->controller([])->import([$tom])->getStatus());
	}
}
