<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Service;

use OCA\Leiterrunde\Db\PersonMapper;
use OCA\LeiterrundeMessdienerplan\Db\Server;
use OCA\LeiterrundeMessdienerplan\Db\ServerMapper;
use OCP\AppFramework\Db\DoesNotExistException;

/**
 * Everybody who can be invited and assigned: people of the people list
 * (positive ids) and altar servers of our own list (negative ids, see Server).
 */
class ParticipantService {
	public function __construct(
		private PersonMapper $personMapper,
		private ServerMapper $serverMapper,
	) {
	}

	/**
	 * @return array{id:int, first_name:string, last_name:string, location_ids:int[], server:bool}
	 * @throws DoesNotExistException
	 */
	public function find(int $id): array {
		if ($id < 0) {
			return $this->fromServer($this->serverMapper->find(-$id));
		}
		$p = $this->personMapper->find($id);
		return [
			'id' => $id, 'first_name' => $p->getFirstName(), 'last_name' => $p->getLastName(),
			'location_ids' => self::personLocations($p->getCustomFields()), 'server' => false,
		];
	}

	/** Name in lists. $short leaves only the first letter of a child's last name, for viewers who do not plan. */
	public function name(int $id, bool $short = false): string {
		try {
			$p = $this->find($id);
		} catch (\Throwable) {
			return '#' . abs($id);
		}
		if ($short && $p['server']) {
			return $p['first_name'] . ' ' . mb_substr($p['last_name'], 0, 1) . '.';
		}
		return $p['last_name'] . ', ' . $p['first_name'];
	}

	/**
	 * All active altar servers: our own list, and people with a default location. Names and locations only.
	 * @return list<array{id:int, first_name:string, last_name:string, location_ids:int[], server:bool}>
	 */
	public function activeServers(): array {
		$out = [];
		foreach ($this->personMapper->findAll(null, null, 2000, activeOnly: true) as $p) {
			$locations = self::personLocations($p->getCustomFields());
			if ($locations !== []) {
				$out[] = [
					'id' => $p->getId(), 'first_name' => $p->getFirstName(), 'last_name' => $p->getLastName(),
					'location_ids' => $locations, 'server' => false,
				];
			}
		}
		return array_merge($out, array_map(fn (Server $s) => $this->fromServer($s), $this->serverMapper->findAll(true)));
	}

	/**
	 * @param int[] $locationIds only servers of these locations, empty for all
	 * @return int[]
	 */
	public function activeServerIds(array $locationIds = []): array {
		$fits = static fn (array $p) => $locationIds === [] || array_intersect($locationIds, $p['location_ids']) !== [];
		return array_column(array_filter($this->activeServers(), $fits), 'id');
	}

	private function fromServer(Server $s): array {
		return [
			'id' => $s->participantId(), 'first_name' => $s->getFirstName(), 'last_name' => $s->getLastName(),
			'location_ids' => $s->locations(), 'server' => true,
		];
	}

	/** @return int[] */
	private static function personLocations(?string $customFields): array {
		$values = json_decode($customFields ?? '{}', true) ?: [];
		return empty($values['messdiener_location']) ? [] : [(int)$values['messdiener_location']];
	}
}
