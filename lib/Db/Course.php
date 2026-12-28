<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Db;

use OCA\Leiterrunde\Db\BaseEntity;

/**
 * A course for altar servers. Whoever took part gets its stamp on the card.
 *
 * @method string getName()
 * @method void setName(string $v)
 * @method string getSymbol()
 * @method void setSymbol(string $v)
 * @method string getColor()
 * @method void setColor(string $v)
 * @method bool getActive()
 * @method void setActive(bool $v)
 * @method int getCreatedAt()
 * @method void setCreatedAt(int $v)
 */
class Course extends BaseEntity {
	/** Drawn in js/main.mjs */
	public const SYMBOLS = ['star', 'cross', 'candle', 'bell', 'book', 'heart'];
	public const COLORS = ['red', 'blue', 'green', 'purple', 'orange'];

	protected string $name = '';
	protected string $symbol = 'star';
	protected string $color = 'red';
	protected bool $active = true;
	protected int $createdAt = 0;

	public function __construct() {
		$this->addType('active', 'boolean');
		$this->addType('createdAt', 'integer');
	}
}
