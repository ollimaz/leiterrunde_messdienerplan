<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\LeiterrundeMessdienerplan\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** Personal links with which children without an account answer the poll. */
class Version1000Date20261228233000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$invites = $schema->getTable('lr_md_invites');
		if (!$invites->hasColumn('link_key')) {
			$invites->addColumn('link_key', Types::STRING, ['notnull' => false, 'length' => 32]);
			$invites->addColumn('link_sent_at', Types::BIGINT, ['notnull' => false]);
		}
		$periods = $schema->getTable('lr_md_periods');
		if (!$periods->hasColumn('answer_until')) {
			$periods->addColumn('answer_until', Types::STRING, ['notnull' => false, 'length' => 10]);
		}
		return $schema;
	}
}
