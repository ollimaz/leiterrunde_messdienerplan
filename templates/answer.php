<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/** @var array $_ */
/** @var \OCP\IL10N $l */
$day = static fn (string $date) => (string)$l->l('date', new \DateTime($date), ['width' => 'full']);
?>
<!DOCTYPE html>
<html lang="<?php p($l->getLanguageCode()); ?>">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title><?php p($l->t('Altar server plan')); ?></title>
	<style>
		body { margin: 0; background: #f3f4f6; color: #181818; font: 17px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
		main { max-width: 560px; margin: 0 auto; padding: 24px 16px 48px; }
		h1 { font-size: 26px; line-height: 1.2; margin: 0 0 8px; }
		p { margin: 0 0 16px; }
		.saved { background: #d9f2df; color: #14532d; border-radius: 10px; padding: 12px 16px; font-weight: 600; }
		fieldset { border: 0; margin: 0 0 12px; padding: 16px; background: #fff; border-radius: 12px; box-shadow: 0 1px 3px rgba(0, 0, 0, .12); }
		legend { float: left; width: 100%; padding: 0; margin: 0 0 12px; font-weight: 700; }
		legend span { display: block; font-weight: 400; color: #4b5563; font-size: 15px; }
		.choice { clear: both; display: flex; gap: 10px; }
		.choice label { flex: 1; position: relative; }
		.choice input { position: absolute; opacity: 0; inset: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
		.choice span { display: block; text-align: center; padding: 12px; border: 2px solid #9ca3af; border-radius: 10px; font-weight: 600; }
		.choice input:checked + .yes { background: #1b7a3d; border-color: #1b7a3d; color: #fff; }
		.choice input:checked + .no { background: #b3261e; border-color: #b3261e; color: #fff; }
		.choice input:focus-visible + span { outline: 3px solid #1f5fa8; outline-offset: 2px; }
		button { width: 100%; padding: 15px; border: 0; border-radius: 10px; background: #00567f; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
		.small { color: #4b5563; font-size: 14px; margin-top: 16px; }
	</style>
</head>
<body>
<main>
<?php if ($_['state'] === 'unknown') { ?>
	<h1><?php p($l->t('This link is not valid')); ?></h1>
	<p><?php p($l->t('Please check that you have opened the whole link, or ask your team for a new one.')); ?></p>
<?php } elseif ($_['state'] === 'over') { ?>
	<h1><?php p($l->t('Answers are no longer possible')); ?></h1>
	<p><?php p($l->t('The deadline has passed or the poll is closed. Please contact your team directly.')); ?></p>
<?php } else { ?>
	<h1><?php p($l->t('Hello %s, when do you have time?', [$_['name']])); ?></h1>
	<p><?php p($_['period']); ?> · <?php p($l->t('Answer or change until %s', [$day($_['until'])])); ?></p>
	<?php if ($_['saved']) { ?>
		<p class="saved" role="status"><?php p($l->t('Thank you, your answers are saved.')); ?></p>
	<?php } ?>
	<?php if ($_['services'] === []) { ?>
		<p><?php p($l->t('There are no services to answer at the moment.')); ?></p>
	<?php } else { ?>
	<form method="post" action="<?php p($_['action']); ?>">
		<?php foreach ($_['services'] as $s) {
			$id = $s->getId();
			$state = $_['answers'][$id] ?? null;
			$place = array_filter([$s->getStartTime() ? $l->t('%s o’clock', [substr($s->getStartTime(), 0, 5)]) : null, $_['locations'][$s->getLocationId()] ?? null]);
			?>
		<fieldset>
			<legend><?php p($day($s->getServiceDate())); ?><span><?php p(implode(' · ', array_merge([$s->getTitle()], $place))); ?></span></legend>
			<div class="choice">
				<label><input type="radio" name="answer[<?php p((string)$id); ?>]" value="yes"<?php if ($state === 'yes') { ?> checked<?php } ?>><span class="yes"><?php p($l->t('Yes')); ?></span></label>
				<label><input type="radio" name="answer[<?php p((string)$id); ?>]" value="no"<?php if ($state === 'no') { ?> checked<?php } ?>><span class="no"><?php p($l->t('No')); ?></span></label>
			</div>
		</fieldset>
		<?php } ?>
		<button type="submit"><?php p($l->t('Save answers')); ?></button>
	</form>
	<?php } ?>
	<p class="small"><?php p($l->t('This link belongs to %s only. Whoever has it can change these answers, so please do not post it in groups.', [$_['name']])); ?></p>
<?php } ?>
</main>
</body>
</html>
