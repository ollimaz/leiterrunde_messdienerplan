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

/** Courses of the altar servers, shown as stamps on their card. */
class Version1000Date20261228230000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		if (!$schema->hasTable('lr_md_courses')) {
			$table = $schema->createTable('lr_md_courses');
			$table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true, 'unsigned' => true]);
			$table->addColumn('name', Types::STRING, ['notnull' => true, 'length' => 60]);
			$table->addColumn('symbol', Types::STRING, ['notnull' => true, 'length' => 20, 'default' => 'star']);
			$table->addColumn('color', Types::STRING, ['notnull' => true, 'length' => 20, 'default' => 'red']);
			// Nextcloud 29 to 32 refuse boolean columns that are not nullable.
			$table->addColumn('active', Types::BOOLEAN, ['notnull' => false, 'default' => true]);
			$table->addColumn('created_at', Types::BIGINT, ['notnull' => true]);
			$table->setPrimaryKey(['id']);
		}
		if (!$schema->hasTable('lr_md_stamps')) {
			$table = $schema->createTable('lr_md_stamps');
			$table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true, 'unsigned' => true]);
			$table->addColumn('server_id', Types::BIGINT, ['notnull' => true]);
			$table->addColumn('course_id', Types::BIGINT, ['notnull' => true]);
			$table->addColumn('stamp_date', Types::STRING, ['notnull' => true, 'length' => 10]);
			$table->addColumn('created_at', Types::BIGINT, ['notnull' => true]);
			$table->setPrimaryKey(['id']);
			$table->addUniqueIndex(['server_id', 'course_id'], 'lr_md_stamp_uniq');
			$table->addIndex(['course_id'], 'lr_md_stamp_course_idx');
		}
		return $schema;
	}
}
