# Changelog

What is new for the people using this app. Older versions: https://github.com/ollimaz/leiterrunde_messdienerplan/releases

## 0.0.14 – 2026-12-28

### Added

- **List of altar servers per location:** Under the new menu item “Altar servers” you can enter children without a Nextcloud account, with their parents, phone and email. A child can belong to several locations.
- **Part of the duty plan:** The children can be invited and assigned like everybody else. They answer with their personal link, or you enter their answers under “Answers”. You can also invite only the altar servers of one location.
- **With the reason when somebody does not fit:** When you invite or assign, you first see everybody who fits. “Show those who do not fit” also lists the others with the reason, for example “Wrong church” or “No time”. After a confirmation you can still choose them.
- **Card for altar servers with stamps:** Under “Altar servers”, “More”, “Courses and stamps” you create courses and tick who took part. Every course has its own stamp. You can print one card or those of a whole location. The card only shows the name, the location and the courses.
- **Import an Excel list:** Under “Altar servers”, “More”, “Import list” you can read an Excel or CSV list. Columns about a course become stamps. You see a preview before anything is saved. Leaders and duplicates are not ticked there.
- **Answers by personal link:** Altar servers without an account get their own link by email and say yes or no for every service. You set the deadline and can remind those who have not answered, and copy, block and renew links. The page only shows the first name and the services at the child's own locations.
- **Privacy:** At first only Leiterrunde admins see the list with the contact details. You can change this under “Roles & permissions”. Those who manage the plan see names and locations. Other roles, for example treasurers, only see the first name and the first letter of the last name of the children.

### Changed

- **One plan instead of two views:** The “Administration” is gone. In the plan, three steps lead through the period: services, invite, answers.
- **Only the next step:** One sentence at the top says where you stand, with the matching button next to it, for example “Send links” or “Close poll and assign”.
- **Less at once:** What you rarely need is under “More”. Editing, deadlines and courses open in a small window. Search and filter only appear when they help.
- **Altar servers:** A click on the name opens the child with card, courses and all actions.
- **Locations** are a menu item of their own. Old links and bookmarks keep working.

## 0.0.10 – 2026-12-25

### Changed

- **Fewer menu items:** Availability, statistics and locations are now views of the “Administration”. Six menu items become three.
- **Choose the period once:** The chosen period stays when you switch between the views.
- Old links and bookmarks keep working.

### Fixed

- Installing the app on a completely new Nextcloud 29, 30, 31 or 32 works now. Until now it stopped with an error. Existing installations were not affected.
