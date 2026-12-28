<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Db;

use OCA\Leiterrunde\Db\BaseEntity;

/**
 * An altar server who is not in the people list, usually a child.
 *
 * Invites, answers and assignments refer to people by person_id. A server from
 * this list uses its negative id there, so the two lists never collide.
 *
 * @method string getFirstName()
 * @method void setFirstName(string $v)
 * @method string getLastName()
 * @method void setLastName(string $v)
 * @method ?string getBirthdate()
 * @method void setBirthdate(?string $v)
 * @method ?string getGuardianName()
 * @method void setGuardianName(?string $v)
 * @method ?string getEmail()
 * @method void setEmail(?string $v)
 * @method ?string getPhone()
 * @method void setPhone(?string $v)
 * @method ?string getNotes()
 * @method void setNotes(?string $v)
 * @method string getLocationIds()
 * @method void setLocationIds(string $v)
 * @method bool getActive()
 * @method void setActive(bool $v)
 * @method int getCreatedAt()
 * @method void setCreatedAt(int $v)
 * @method int getUpdatedAt()
 * @method void setUpdatedAt(int $v)
 */
class Server extends BaseEntity {
	protected string $firstName = '';
	protected string $lastName = '';
	protected ?string $birthdate = null;
	protected ?string $guardianName = null;
	protected ?string $email = null;
	protected ?string $phone = null;
	protected ?string $notes = null;
	/** JSON list of location ids */
	protected string $locationIds = '[]';
	protected bool $active = true;
	protected int $createdAt = 0;
	protected int $updatedAt = 0;

	public function __construct() {
		$this->addType('active', 'boolean');
		$this->addType('createdAt', 'integer');
		$this->addType('updatedAt', 'integer');
	}

	/** The id used as person_id in invites, answers and assignments. */
	public function participantId(): int {
		return -(int)$this->getId();
	}

	/** @return int[] */
	public function locations(): array {
		return array_map('intval', json_decode($this->getLocationIds() ?: '[]', true) ?: []);
	}

	public function jsonSerialize(): array {
		return ['location_ids' => $this->locations(), 'participant_id' => $this->participantId()] + parent::jsonSerialize();
	}
}
