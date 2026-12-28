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
use OCA\LeiterrundeMessdienerplan\Controller\Api\LocationsController;
use OCA\LeiterrundeMessdienerplan\Db\Location;
use OCA\LeiterrundeMessdienerplan\Db\LocationMapper;
use OCA\LeiterrundeMessdienerplan\Db\Server;
use OCA\LeiterrundeMessdienerplan\Db\ServerMapper;
use OCA\LeiterrundeMessdienerplan\Db\ServiceMapper;
use OCP\IRequest;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class LocationsControllerTest extends TestCase {
	/** @var string[] write operations that reached the database layer */
	private array $writes = [];

	private function controller(bool $allowed = true, array $params = [], int $services = 0, array $servers = []): LocationsController {
		$this->writes = [];
		$perm = $this->createMock(PermissionService::class);
		$perm->expects($this->once())->method('require')->with('messdiener.manage')->willReturnCallback(static function () use ($allowed): void {
			if (!$allowed) {
				throw new ForbiddenException('No permission');
			}
		});
		$mapper = $this->createMock(LocationMapper::class);
		$mapper->method('find')->willReturnCallback(static function (): Location {
			$l = new Location();
			$l->setId(4);
			$l->setName('St. Beispiel');
			$l->setActive(true);
			return $l;
		});
		foreach (['insert', 'update', 'delete'] as $op) {
			$mapper->method($op)->willReturnCallback(function (Location $l) use ($op): Location {
				$this->writes[] = $op;
				$l->setId(4);
				return $l;
			});
		}
		$request = $this->createStub(IRequest::class);
		$request->method('getParams')->willReturn($params);
		$serviceMapper = $this->createStub(ServiceMapper::class);
		$serviceMapper->method('countForLocation')->willReturn($services);
		$serverMapper = $this->createStub(ServerMapper::class);
		$serverMapper->method('findAll')->willReturn($servers);
		return new LocationsController($request, $this->createStub(LoggerInterface::class), $perm, $mapper, $serviceMapper, $serverMapper, $this->createStub(AuditService::class));
	}

	public function testManagerCreatesUpdatesAndDeletesLocation(): void {
		$r = $this->controller()->create(' St. Beispiel ', 'Musterweg 1');
		$this->assertSame(201, $r->getStatus());
		$this->assertSame(['insert'], $this->writes);

		$this->assertSame(200, $this->controller(true, ['active' => false])->update(4, null, null, false)->getStatus());
		$this->assertSame(['update'], $this->writes);

		$this->assertSame(200, $this->controller()->destroy(4)->getStatus());
		$this->assertSame(['delete'], $this->writes);
	}

	public function testChangesNeedManageRight(): void {
		$this->assertSame(403, $this->controller(false)->create('St. Beispiel')->getStatus());
		$this->assertSame([], $this->writes);
		$this->assertSame(403, $this->controller(false, ['name' => 'Neu'])->update(4, 'Neu')->getStatus());
		$this->assertSame([], $this->writes);
		$this->assertSame(403, $this->controller(false)->destroy(4)->getStatus());
		$this->assertSame([], $this->writes);
	}

	public function testRejectsInvalidInput(): void {
		foreach ([['  ', null], [str_repeat('x', 256), null], ['St. Beispiel', str_repeat('x', 501)]] as [$name, $address]) {
			$this->assertSame(422, $this->controller()->create($name, $address)->getStatus());
			$this->assertSame([], $this->writes);
		}
		$this->assertSame(422, $this->controller(true, ['name' => ''])->update(4, '')->getStatus());
		$this->assertSame([], $this->writes);
	}

	public function testKeepsLocationThatIsUsedByServices(): void {
		$this->assertSame(422, $this->controller(true, [], 2)->destroy(4)->getStatus());
		$this->assertSame([], $this->writes);
	}

	public function testKeepsLocationWithAltarServers(): void {
		$s = new Server();
		$s->setLocationIds('[4]');
		$this->assertSame(422, $this->controller(true, [], 0, [$s])->destroy(4)->getStatus());
		$this->assertSame([], $this->writes);
	}
}
