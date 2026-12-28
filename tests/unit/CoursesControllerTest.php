<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Tests;

use OCA\Leiterrunde\Exception\ForbiddenException;
use OCA\Leiterrunde\Service\AuditService;
use OCA\Leiterrunde\Service\PermissionService;
use OCA\LeiterrundeMessdienerplan\Controller\Api\CoursesController;
use OCA\LeiterrundeMessdienerplan\Db\Course;
use OCA\LeiterrundeMessdienerplan\Db\CourseMapper;
use OCA\LeiterrundeMessdienerplan\Db\Server;
use OCA\LeiterrundeMessdienerplan\Db\ServerMapper;
use OCA\LeiterrundeMessdienerplan\Db\Stamp;
use OCA\LeiterrundeMessdienerplan\Db\StampMapper;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\IRequest;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class CoursesControllerTest extends TestCase {
	private array $writes = [];

	private function controller(bool $allowed = true, ?Stamp $existing = null): CoursesController {
		$this->writes = [];
		$perm = $this->createMock(PermissionService::class);
		$perm->expects($this->once())->method('require')->with('messdiener.children')->willReturnCallback(static function () use ($allowed): void {
			if (!$allowed) {
				throw new ForbiddenException('No permission');
			}
		});
		$courses = $this->createMock(CourseMapper::class);
		$courses->method('find')->willReturnCallback(static function (int $id): Course {
			if ($id !== 3) {
				throw new DoesNotExistException('');
			}
			$c = new Course();
			$c->setId(3);
			$c->setName('Weihrauch');
			return $c;
		});
		$stamps = $this->createMock(StampMapper::class);
		$stamps->method('findOne')->willReturn($existing);
		$stamps->method('deleteForCourse')->willReturnCallback(function (int $id): void {
			$this->writes[] = ['clear', $id];
		});
		foreach (['insert', 'update', 'delete'] as $op) {
			$courses->method($op)->willReturnCallback(function (Course $c) use ($op): Course {
				$this->writes[] = [$op, $c->getName()];
				$c->setId($c->getId() ?? 4);
				return $c;
			});
			$stamps->method($op)->willReturnCallback(function (Stamp $s) use ($op): Stamp {
				$this->writes[] = [$op, $s->getServerId(), $s->getCourseId(), $s->getStampDate()];
				return $s;
			});
		}
		$servers = $this->createMock(ServerMapper::class);
		$servers->method('find')->willReturnCallback(static fn (int $id) => $id === 7 ? new Server() : throw new DoesNotExistException(''));
		return new CoursesController($this->createStub(IRequest::class), $this->createStub(LoggerInterface::class), $perm,
			$courses, $stamps, $servers, $this->createStub(AuditService::class));
	}

	private function stamp(): Stamp {
		$s = new Stamp();
		$s->setServerId(7);
		$s->setCourseId(3);
		$s->setStampDate('2026-01-01');
		return $s;
	}

	public function testCoursesAreValidated(): void {
		$this->assertSame(201, $this->controller()->create(' Lektoren ', 'book', 'blue')->getStatus());
		$this->assertSame([['insert', 'Lektoren']], $this->writes);
		foreach ([[' '], [str_repeat('x', 61)], ['A', 'skull'], ['A', 'star', 'url(x)']] as $args) {
			$this->assertSame(422, $this->controller()->create(...$args)->getStatus());
			$this->assertSame([], $this->writes);
		}
	}

	public function testUpdateKeepsWhatWasNotSent(): void {
		$r = $this->controller()->update(3, active: false)->getData();
		$this->assertSame(['Weihrauch', 'star', false], [$r['name'], $r['symbol'], $r['active']]);
	}

	public function testDeleteAlsoRemovesTheStamps(): void {
		$this->controller()->destroy(3);
		$this->assertSame([['clear', 3], ['delete', 'Weihrauch']], $this->writes);
	}

	public function testStampIsGivenOnceChangedAndRemoved(): void {
		$this->assertSame(200, $this->controller()->stamp(3, 7, '2026-05-02')->getStatus());
		$this->assertSame([['insert', 7, 3, '2026-05-02']], $this->writes);
		$this->controller(true, $this->stamp())->stamp(3, 7, '2026-05-02');
		$this->assertSame([['update', 7, 3, '2026-05-02']], $this->writes);
		$this->controller(true, $this->stamp())->stamp(3, 7);
		$this->assertSame([['delete', 7, 3, '2026-01-01']], $this->writes);
	}

	public function testStampRejectsWrongInput(): void {
		foreach ([[3, 7, '2026-02-31', 422], [3, 7, '2999-01-01', 422], [3, 8, '2026-01-01', 404], [9, 7, '2026-01-01', 404]] as [$course, $server, $date, $status]) {
			$this->assertSame($status, $this->controller()->stamp($course, $server, $date)->getStatus());
			$this->assertSame([], $this->writes);
		}
	}

	public function testNeedsTheRightForTheList(): void {
		$this->assertSame(403, $this->controller(false)->index()->getStatus());
		$this->assertSame(403, $this->controller(false)->create('A')->getStatus());
		$this->assertSame(403, $this->controller(false)->update(3, 'A')->getStatus());
		$this->assertSame(403, $this->controller(false)->destroy(3)->getStatus());
		$this->assertSame(403, $this->controller(false)->stamp(3, 7, '2026-01-01')->getStatus());
		$this->assertSame([], $this->writes);
	}
}
