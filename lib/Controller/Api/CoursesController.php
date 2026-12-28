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
use OCA\LeiterrundeMessdienerplan\Db\Course;
use OCA\LeiterrundeMessdienerplan\Db\CourseMapper;
use OCA\LeiterrundeMessdienerplan\Db\ServerMapper;
use OCA\LeiterrundeMessdienerplan\Db\Stamp;
use OCA\LeiterrundeMessdienerplan\Db\StampMapper;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use Psr\Log\LoggerInterface;

/** Courses of the altar servers and the stamps on their cards. */
class CoursesController extends ApiController {
	public function __construct(
		IRequest $request,
		LoggerInterface $logger,
		private PermissionService $perm,
		private CourseMapper $mapper,
		private StampMapper $stampMapper,
		private ServerMapper $serverMapper,
		private AuditService $audit,
	) {
		parent::__construct(Application::APP_ID, $request, $logger);
	}

	/** All courses with all stamps. */
	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function index(): JSONResponse {
		return $this->wrap(function () {
			$this->perm->require('messdiener.children');
			return [
				'courses' => array_map(static fn (Course $c) => $c->jsonSerialize(), $this->mapper->findAll()),
				'stamps' => array_map(static fn (Stamp $s) => [
					'server_id' => $s->getServerId(), 'course_id' => $s->getCourseId(), 'date' => $s->getStampDate(),
				], $this->stampMapper->findAll()),
			];
		});
	}

	#[NoAdminRequired]
	public function create(string $name, string $symbol = 'star', string $color = 'red'): JSONResponse {
		return $this->wrap(function () use ($name, $symbol, $color) {
			$this->perm->require('messdiener.children');
			$c = new Course();
			$this->applyFields($c, $name, $symbol, $color);
			$c->setActive(true);
			$c->setCreatedAt(time());
			$c = $this->mapper->insert($c);
			$this->audit->diff('md_course', $c->getId(), null, ['_action' => 'created']);
			return new JSONResponse($c->jsonSerialize(), Http::STATUS_CREATED);
		});
	}

	#[NoAdminRequired]
	public function update(int $id, ?string $name = null, ?string $symbol = null, ?string $color = null, ?bool $active = null): JSONResponse {
		return $this->wrap(function () use ($id, $name, $symbol, $color, $active) {
			$this->perm->require('messdiener.children');
			$c = $this->mapper->find($id);
			$before = $c->jsonSerialize();
			$this->applyFields($c, $name ?? $c->getName(), $symbol ?? $c->getSymbol(), $color ?? $c->getColor());
			if ($active !== null) {
				$c->setActive($active);
			}
			$c = $this->mapper->update($c);
			$this->audit->diff('md_course', $id, $before, $c->jsonSerialize());
			return $c->jsonSerialize();
		});
	}

	/** Deletes the course and its stamps on all cards. */
	#[NoAdminRequired]
	public function destroy(int $id): JSONResponse {
		return $this->wrap(function () use ($id) {
			$this->perm->require('messdiener.children');
			$c = $this->mapper->find($id);
			$this->stampMapper->deleteForCourse($id);
			$this->mapper->delete($c);
			$this->audit->diff('md_course', $id, null, ['_action' => 'deleted']);
			return ['ok' => true];
		});
	}

	/** Give a stamp or change its date. Without a date the stamp is removed. */
	#[NoAdminRequired]
	public function stamp(int $id, int $server_id, ?string $date = null): JSONResponse {
		return $this->wrap(function () use ($id, $server_id, $date) {
			$this->perm->require('messdiener.children');
			$this->mapper->find($id);
			$this->serverMapper->find($server_id);
			$stamp = $this->stampMapper->findOne($server_id, $id);
			if ($date === null || $date === '') {
				if ($stamp !== null) {
					$this->stampMapper->delete($stamp);
				}
			} else {
				$d = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
				// One day of tolerance, because the server can be in another time zone.
				if ($d === false || $d->format('Y-m-d') !== $date || $date < '1950-01-01' || $d > new \DateTimeImmutable('+1 day')) {
					throw new ApiException('Invalid date of the course', 422);
				}
				$new = $stamp ?? new Stamp();
				$new->setServerId($server_id);
				$new->setCourseId($id);
				$new->setStampDate($date);
				if ($stamp === null) {
					$new->setCreatedAt(time());
					$this->stampMapper->insert($new);
				} else {
					$this->stampMapper->update($new);
				}
			}
			$this->audit->diff('md_server', $server_id, null, ['_action' => 'updated']);
			return ['ok' => true];
		});
	}

	private function applyFields(Course $c, string $name, string $symbol, string $color): void {
		$name = trim($name);
		if ($name === '' || mb_strlen($name) > 60) {
			throw new ApiException('Name ist erforderlich', 422);
		}
		if (!in_array($symbol, Course::SYMBOLS, true) || !in_array($color, Course::COLORS, true)) {
			throw new ApiException('Invalid stamp', 422);
		}
		$c->setName($name);
		$c->setSymbol($symbol);
		$c->setColor($color);
	}
}
