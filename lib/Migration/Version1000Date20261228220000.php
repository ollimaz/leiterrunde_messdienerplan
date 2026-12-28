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

/** Own list of altar servers (mostly children), separate from the people list. */
class Version1000Date20261228220000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		if ($schema->hasTable('lr_md_servers')) {
			return null;
		}
		$table = $schema->createTable('lr_md_servers');
		$table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true, 'unsigned' => true]);
		$table->addColumn('first_name', Types::STRING, ['notnull' => true, 'length' => 100]);
		$table->addColumn('last_name', Types::STRING, ['notnull' => true, 'length' => 100]);
		$table->addColumn('birthdate', Types::STRING, ['notnull' => false, 'length' => 10]);
		$table->addColumn('guardian_name', Types::STRING, ['notnull' => false, 'length' => 200]);
		$table->addColumn('email', Types::STRING, ['notnull' => false, 'length' => 255]);
		$table->addColumn('phone', Types::STRING, ['notnull' => false, 'length' => 100]);
		$table->addColumn('notes', Types::TEXT, ['notnull' => false]);
		$table->addColumn('location_ids', Types::STRING, ['notnull' => true, 'length' => 1000, 'default' => '[]']);
		// Nextcloud 29 to 32 refuse boolean columns that are not nullable.
		$table->addColumn('active', Types::BOOLEAN, ['notnull' => false, 'default' => true]);
		$table->addColumn('created_at', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('updated_at', Types::BIGINT, ['notnull' => true]);
		$table->setPrimaryKey(['id']);
		return $schema;
	}
}
