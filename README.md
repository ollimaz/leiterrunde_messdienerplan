# Leiterrunde: Messdienerplan

**Der Dienstplan für Messdienerinnen und Messdiener:** Die Eingeladenen geben an, wann sie können, und die App teilt fair ein. Auch für mehrere Kirchorte.

*English: duty planning for altar servers in Nextcloud, with availability polls and fair assignment. The interface is available in German and English.*

[Im Nextcloud App Store](https://apps.nextcloud.com/apps/leiterrunde_messdienerplan) · [Alle Versionen](https://github.com/ollimaz/leiterrunde_messdienerplan/releases) · [Änderungen](CHANGELOG.de.md) · [Fehler melden](https://github.com/ollimaz/leiterrunde_messdienerplan/issues)

![Dienstplan mit allen Einteilungen](.github/screenshots/dienstplan.png)

## Was die App kann

- **Messdiener je Kirchort:** eine eigene Liste für Kinder ohne Nextcloud-Konto, mit Kontakt der Eltern.
- **Antworten ohne Konto:** Messdiener bekommen einen persönlichen Link per E-Mail und antworten mit Ja oder Nein.
- **Import:** bestehende Excel- oder CSV-Listen mit Vorschau übernehmen.
- **Messdienerausweis:** zum Ausdrucken, mit einem Stempel für jeden besuchten Kurs.
- **Dienste planen:** Zeiträume anlegen und Gottesdienste eintragen, einzeln oder als Serie (wöchentlich, alle zwei Wochen, monatlich).
- **Verfügbarkeit abfragen:** Alle Eingeladenen geben für jeden Termin an, ob sie können. Dafür genügt ein Nextcloud-Konto, das einer Person zugeordnet ist.
- **Fair einteilen:** Beim Schließen der Abfrage verteilt die App die Dienste. Sie nimmt nur, wer zugesagt hat, teilt niemanden zweimal am selben Tag ein und füllt schwierige Termine zuerst. Was ihr von Hand eingeteilt habt, bleibt.
- **Meine Dienste:** Jede Person sieht ihre eigenen Termine.
- **Drucken:** die Übersicht der Verfügbarkeit auf Papier oder als PDF.
- **Statistik:** Wer hat wie oft gedient?

![Wer kann wann?](.github/screenshots/verfuegbarkeit.png)

![Dienste und Einladungen verwalten](.github/screenshots/verwaltung.png)

## So läuft es ab

1. Unter „Kirchorte“ eure Kirchen und im Dienstplan unter „Mehr“ einen Zeitraum anlegen.
2. Im Dienstplan die Dienste eintragen und die Messdiener einladen.
3. Alle beantworten die Abfrage unter „Meine Dienste“, Kinder ohne Konto über ihren persönlichen Link.
4. „Abfrage schließen und einteilen“ wählen und den Plan bei Bedarf von Hand anpassen.

## Die Apps der Leiterrunde

| App | Wofür |
|---|---|
| [Leiterrunde](https://github.com/ollimaz/leiterrunde) | Personen, Rollen und Rechte, Dokumente. Grundlage für alle anderen Apps |
| [Veranstaltungen](https://github.com/ollimaz/leiterrunde_veranstaltungen) | Freizeiten und Aktionen mit Anmeldungen, Familien, Nachrichten und Kiosk |
| [Finanzen](https://github.com/ollimaz/leiterrunde_finanzen) | Auslagen, Zahlungseingänge, Bankkonten |
| [Schulungen](https://github.com/ollimaz/leiterrunde_schulungen) | Nachweise, Führungszeugnisse, Erinnerungen |
| [Messdienerplan](https://github.com/ollimaz/leiterrunde_messdienerplan) | Dienstplan mit Abfrage und automatischer Einteilung |
| [Leiterrunde Anmeldung](https://github.com/ollimaz/leiterrunde-anmeldung) | WordPress-Plugin: Anmeldung auf eurer Website |

## Installation

Ihr braucht Nextcloud 29 bis 36 und zuerst die App [Leiterrunde](https://github.com/ollimaz/leiterrunde).

1. In Nextcloud als Administrator „Apps“ öffnen und nach „Leiterrunde“ suchen.
2. Zuerst „Leiterrunde“ installieren, dann „Messdienerplan“.
3. Rechte prüfen: Verwaltungseinstellungen, „Leiterrunde“, „Rollen & Berechtigungen“.

## For developers

This part is in English, like the source code.

### Install from source

```bash
cd /path/to/nextcloud/apps
git clone https://github.com/ollimaz/leiterrunde.git
git clone https://github.com/ollimaz/leiterrunde_messdienerplan.git
occ app:enable leiterrunde
occ app:enable leiterrunde_messdienerplan
```

### Permissions

- `messdiener.read`: see the plan and your own duties (default: every Leiterrunde role)
- `messdiener.manage`: manage locations, periods, services, invitations and the availability of others, run the assignment, see statistics (default: leaders and administrators)
- `messdiener.children`: see and edit the list of altar servers with the contact details of their parents (default: administrators)

Answering a poll needs no Leiterrunde role. Any signed-in user whose person record is invited to an open period can answer.

### Localization

Source strings are English, the maintained translation is German. Only `l10n/de.json` is edited by hand, the other files are built with [`l10n-tools`](https://github.com/ollimaz/leiterrunde/tree/main/l10n-tools) from the core app.

### Tests

```bash
phpunit -c tests/phpunit.xml
node --test tests/*.mjs
```

## Lizenz

[AGPL-3.0-or-later](LICENSE)
