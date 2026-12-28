<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

if (!interface_exists(\OCP\IUser::class)) {
	eval('namespace OCP\\AppFramework\\Db; abstract class QBMapper { public function __construct(...$a) {} public function insert(Entity $e) { return $e; } public function update(Entity $e) { return $e; } public function delete(Entity $e) { return $e; } } abstract class Entity { protected $id; public function getId() { return $this->id; } public function setId($v) { $this->id = $v; } public function addType(string $p, string $t): void {} public function __call($n, $a) { $prop = lcfirst(preg_replace("/^(get|set)/", "", $n)); if (str_starts_with($n, "get")) { return $this->$prop ?? null; } $this->$prop = $a[0] ?? null; } }');
	eval('namespace OCP; interface IUser { public function getUID(): string; }');
	eval('namespace OCP; interface IL10N { public function t(string $text, array $parameters = []): string; public function n(string $text_singular, string $text_plural, int $count, array $parameters = []): string; public function l(string $type, $data = null, array $options = []); }');
	eval('namespace OCP\\AppFramework\\Db; class DoesNotExistException extends \\Exception {}');
}

// Minimal stand-ins so that controllers can be tested without a Nextcloud server.
if (!interface_exists(\OCP\IRequest::class)) {
	eval('namespace OCP; interface IRequest { public function getParams(): array; }');
}
if (!interface_exists(\OCP\IDBConnection::class)) {
	eval('namespace OCP; interface IDBConnection { public function beginTransaction(); public function commit(); public function rollBack(); }');
}
if (!interface_exists(\OCP\Security\ICrypto::class)) {
	eval('namespace OCP\\Security; interface ICrypto { public function calculateHMAC(string $message, string $password = ""): string; } interface ISecureRandom { public const CHAR_ALPHANUMERIC = "a"; public function generate(int $length, string $characters = ""): string; }');
	eval('namespace OCP; interface IURLGenerator { public function linkToRouteAbsolute(string $routeName, array $arguments = []): string; } interface IDateTimeZone { public function getTimeZone($timestamp = false): \\DateTimeZone; }');
	eval('namespace OCP\\Mail; interface IMessage { public function setTo(array $r); public function useTemplate($t); } interface IMailer { public function validateMailAddress(string $email): bool; public function createEMailTemplate(string $id, array $data = []); public function createMessage(); public function send(IMessage $m): array; } interface IEMailTemplate { public function setSubject(string $s); public function addHeader(); public function addHeading(string $t, $p = ""); public function addBodyText(string $t, $p = ""); public function addBodyButton(string $t, string $u, $p = ""); public function addFooter(string $t = "", ?string $l = null); }');
}
if (!interface_exists(\Psr\Log\LoggerInterface::class)) {
	eval('namespace Psr\\Log; interface LoggerInterface { public function error($message, array $context = []): void; }');
}
if (!class_exists(\OCP\AppFramework\App::class)) {
	eval('namespace OCP\\AppFramework; class App {}');
	eval('namespace OCP\\AppFramework\\Bootstrap; interface IBootstrap {} interface IRegistrationContext {} interface IBootContext {}');
}
if (!class_exists(\OCP\AppFramework\Controller::class)) {
	eval('namespace OCP\\AppFramework; abstract class Controller { public function __construct(protected string $appName, protected \\OCP\\IRequest $request) {} }');
}
if (!class_exists(\OCP\AppFramework\Http::class)) {
	eval('namespace OCP\\AppFramework; class Http { public const STATUS_OK = 200; public const STATUS_CREATED = 201; public const STATUS_FORBIDDEN = 403; public const STATUS_NOT_FOUND = 404; public const STATUS_INTERNAL_SERVER_ERROR = 500; }');
}
if (!class_exists(\OCP\Server::class)) {
	// Only used for the translations of error messages: returns the text unchanged.
	eval('namespace OCP; class Server { public static function get(string $class): object { return new class { public function get(string $app): \\OCP\\IL10N { return new class implements \\OCP\\IL10N { public function t(string $text, array $parameters = []): string { return $text; } public function n(string $text_singular, string $text_plural, int $count, array $parameters = []): string { return $text_plural; } public function l(string $type, $data = null, array $options = []) { return ""; } }; } }; } }');
}
if (!class_exists(\OCP\AppFramework\Http\JSONResponse::class)) {
	eval('namespace OCP\\AppFramework\\Http; class JSONResponse { public function __construct(private mixed $data = [], private int $status = 200) {} public function getData(): mixed { return $this->data; } public function getStatus(): int { return $this->status; } }');
}

spl_autoload_register(static function (string $class): void {
	foreach (['OCA\\LeiterrundeMessdienerplan\\' => __DIR__ . '/../lib/', 'OCA\\Leiterrunde\\' => __DIR__ . '/../../leiterrunde/lib/'] as $prefix => $dir) {
		if (str_starts_with($class, $prefix)) {
			$file = $dir . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
			if (is_file($file)) {
				require_once $file;
			}
		}
	}
});
