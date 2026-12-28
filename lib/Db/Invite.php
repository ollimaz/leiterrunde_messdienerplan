<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Db;

use OCA\Leiterrunde\Db\BaseEntity;

/**
 * @method int getPeriodId()
 * @method void setPeriodId(int $v)
 * @method int getPersonId()
 * @method void setPersonId(int $v)
 * @method int getCreatedAt()
 * @method void setCreatedAt(int $v)
 * @method ?string getLinkKey()
 * @method void setLinkKey(?string $v)
 * @method ?int getLinkSentAt()
 * @method void setLinkSentAt(?int $v)
 */
class Invite extends BaseEntity {
	protected int $periodId = 0;
	protected int $personId = 0;
	protected int $createdAt = 0;
	/** null: no link yet, '': blocked, else the random part of the link; never leaves the server */
	protected ?string $linkKey = null;
	protected ?int $linkSentAt = null;

	public function __construct() {
		foreach (['periodId', 'personId', 'createdAt', 'linkSentAt'] as $p) {
			$this->addType($p, 'integer');
		}
	}

	public function jsonSerialize(): array {
		return array_diff_key(parent::jsonSerialize(), ['link_key' => 1, 'link_sent_at' => 1]);
	}
}
