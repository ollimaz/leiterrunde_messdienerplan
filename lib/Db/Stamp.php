<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Db;

use OCA\Leiterrunde\Db\BaseEntity;

/**
 * A course that a child of our own list has taken.
 *
 * @method int getServerId()
 * @method void setServerId(int $v)
 * @method int getCourseId()
 * @method void setCourseId(int $v)
 * @method string getStampDate()
 * @method void setStampDate(string $v)
 * @method int getCreatedAt()
 * @method void setCreatedAt(int $v)
 */
class Stamp extends BaseEntity {
	protected int $serverId = 0;
	protected int $courseId = 0;
	protected string $stampDate = '';
	protected int $createdAt = 0;

	/** One day of tolerance, because the server can be in another time zone. */
	public static function isValidDate(string $date): bool {
		$d = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
		return $d !== false && $d->format('Y-m-d') === $date && $date >= '1950-01-01' && $d <= new \DateTimeImmutable('+1 day');
	}

	public function __construct() {
		$this->addType('serverId', 'integer');
		$this->addType('courseId', 'integer');
		$this->addType('createdAt', 'integer');
	}
}
