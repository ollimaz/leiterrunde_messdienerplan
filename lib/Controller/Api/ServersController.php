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
use OCA\LeiterrundeMessdienerplan\Db\AssignmentMapper;
use OCA\LeiterrundeMessdienerplan\Db\AvailabilityMapper;
use OCA\LeiterrundeMessdienerplan\Db\InviteMapper;
use OCA\LeiterrundeMessdienerplan\Db\LocationMapper;
use OCA\LeiterrundeMessdienerplan\Db\Server;
use OCA\LeiterrundeMessdienerplan\Db\ServerMapper;
use OCA\LeiterrundeMessdienerplan\Db\StampMapper;
use OCA\LeiterrundeMessdienerplan\Service\ParticipantService;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use Psr\Log\LoggerInterface;

/**
 * List of altar servers with the contact details of their parents.
 * The change log only records that something changed, never the children's data.
 */
class ServersController extends ApiController {
	/** field => [setter, max length] */
	private const OPTIONAL = [
		'guardian_name' => ['setGuardianName', 200],
		'email' => ['setEmail', 255],
		'phone' => ['setPhone', 100],
		'notes' => ['setNotes', 2000],
	];

	public function __construct(
		IRequest $request,
		LoggerInterface $logger,
		private PermissionService $perm,
		private ServerMapper $mapper,
		private LocationMapper $locationMapper,
		private InviteMapper $inviteMapper,
		private AvailabilityMapper $availMapper,
		private AssignmentMapper $assignMapper,
		private StampMapper $stampMapper,
		private ParticipantService $participants,
		private AuditService $audit,
	) {
		parent::__construct(Application::APP_ID, $request, $logger);
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function index(): JSONResponse {
		return $this->wrap(function () {
			$this->perm->require('messdiener.children');
			return array_map(static fn (Server $s) => $s->jsonSerialize(), $this->mapper->findAll());
		});
	}

	/** Names and locations for the pickers of those who plan, without contact details. */
	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function options(): JSONResponse {
		return $this->wrap(function () {
			$this->perm->require('messdiener.manage');
			return $this->participants->activeServers();
		});
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function show(int $id): JSONResponse {
		return $this->wrap(function () use ($id) {
			$this->perm->require('messdiener.children');
			return $this->mapper->find($id)->jsonSerialize();
		});
	}

	#[NoAdminRequired]
	public function create(
		string $first_name,
		string $last_name,
		array $location_ids = [],
		?string $birthdate = null,
		?string $guardian_name = null,
		?string $email = null,
		?string $phone = null,
		?string $notes = null,
	): JSONResponse {
		return $this->wrap(function () use ($first_name, $last_name, $location_ids, $birthdate, $guardian_name, $email, $phone, $notes) {
			$this->perm->require('messdiener.children');
			$s = new Server();
			$this->applyFields($s, compact('first_name', 'last_name', 'location_ids', 'birthdate', 'guardian_name', 'email', 'phone', 'notes'));
			$this->assertNew($s);
			$s->setActive(true);
			$s->setCreatedAt(time());
			$s->setUpdatedAt(time());
			$s = $this->mapper->insert($s);
			$this->audit->diff('md_server', $s->getId(), null, ['_action' => 'created']);
			return new JSONResponse($s->jsonSerialize(), Http::STATUS_CREATED);
		});
	}

	#[NoAdminRequired]
	public function update(
		int $id,
		?string $first_name = null,
		?string $last_name = null,
		?array $location_ids = null,
		?string $birthdate = null,
		?string $guardian_name = null,
		?string $email = null,
		?string $phone = null,
		?string $notes = null,
		?bool $active = null,
	): JSONResponse {
		return $this->wrap(function () use ($id, $first_name, $last_name, $location_ids, $birthdate, $guardian_name, $email, $phone, $notes, $active) {
			$this->perm->require('messdiener.children');
			$s = $this->mapper->find($id);
			$data = compact('first_name', 'last_name', 'location_ids', 'birthdate', 'guardian_name', 'email', 'phone', 'notes');
			$this->applyFields($s, array_intersect_key($data, $this->request->getParams()));
			$this->assertNew($s);
			if ($active !== null) {
				$s->setActive($active);
			}
			$s->setUpdatedAt(time());
			$s = $this->mapper->update($s);
			$this->audit->diff('md_server', $id, null, ['_action' => 'updated']);
			return $s->jsonSerialize();
		});
	}

	/** Removes the child with all invites, answers, duties and stamps. */
	#[NoAdminRequired]
	public function destroy(int $id): JSONResponse {
		return $this->wrap(function () use ($id) {
			$this->perm->require('messdiener.children');
			$s = $this->mapper->find($id);
			$pid = $s->participantId();
			$this->assignMapper->deleteForPerson($pid);
			$this->availMapper->deleteForPerson($pid);
			$this->inviteMapper->deleteForPerson($pid);
			$this->stampMapper->deleteForServer($id);
			$this->mapper->delete($s);
			$this->audit->diff('md_server', $id, null, ['_action' => 'deleted']);
			return ['ok' => true];
		});
	}

	/** The same child is only entered once; one child can belong to several locations. */
	private function assertNew(Server $s): void {
		$key = static fn (Server $x) => mb_strtolower($x->getFirstName() . '|' . $x->getLastName()) . '|' . $x->getBirthdate();
		foreach ($this->mapper->findAll() as $other) {
			if ($other->getId() !== $s->getId() && $key($other) === $key($s)) {
				throw new ApiException('This altar server is already in the list', 422);
			}
		}
	}

	private function applyFields(Server $s, array $data): void {
		foreach (['first_name' => 'setFirstName', 'last_name' => 'setLastName'] as $field => $setter) {
			if (array_key_exists($field, $data)) {
				$v = trim((string)$data[$field]);
				if ($v === '' || mb_strlen($v) > 100) {
					throw new ApiException('First and last name are required', 422);
				}
				$s->$setter($v);
			}
		}
		foreach (self::OPTIONAL as $field => [$setter, $max]) {
			if (array_key_exists($field, $data)) {
				$v = trim((string)$data[$field]);
				if (mb_strlen($v) > $max) {
					throw new ApiException('Text is too long', 422);
				}
				if ($field === 'email' && $v !== '' && filter_var($v, FILTER_VALIDATE_EMAIL) === false) {
					throw new ApiException('Invalid email address', 422);
				}
				$s->$setter($v === '' ? null : $v);
			}
		}
		if (array_key_exists('birthdate', $data)) {
			$v = (string)$data['birthdate'];
			$d = \DateTimeImmutable::createFromFormat('!Y-m-d', $v);
			if ($v !== '' && ($d === false || $d->format('Y-m-d') !== $v || $v < '1900-01-01' || $v > date('Y-m-d'))) {
				throw new ApiException('Invalid date of birth', 422);
			}
			$s->setBirthdate($v === '' ? null : $v);
		}
		if (array_key_exists('location_ids', $data)) {
			$ids = [];
			foreach ((array)$data['location_ids'] as $id) {
				if (!is_int($id) && !(is_string($id) && ctype_digit($id))) {
					throw new ApiException('Invalid location', 422);
				}
				$ids[] = $this->locationMapper->find((int)$id)->getId();
			}
			$ids = array_values(array_unique($ids));
			if ($ids === [] || count($ids) > 50) {
				throw new ApiException('Choose at least one location', 422);
			}
			$s->setLocationIds(json_encode($ids, JSON_THROW_ON_ERROR));
		}
	}
}
