# Every Endpoint is edited the same way

Every Step's Endpoint is edited as `component:path?options`: one Component picker, one Path field with the Component's syntax as a hint, and Options as key–value rows. No Component gets its own form. We considered rich per-Component forms, as Boomi and n8n have (separate Host, Port and Directory fields for SFTP, for example), because they're friendlier to less technical users. We chose one generic editor because Assimbly offers every Component Apache Camel offers, and hand-made forms would need upkeep with every Camel release and would leave new Components looking second-class. Everything the editor shows comes from the Camel catalogue at runtime: titles, descriptions, categories, the path syntax, and each Option's type, default, group, required flag, secret flag and consumer or producer side.

## Consequences

- An Option's type only changes its value field: an on/off switch for a boolean, a dropdown for an enum, a number field for a number, a masked field for a secret. The key stays a key, and an Option the catalogue doesn't know can still be typed by hand.
- The step picker's categories are the catalogue's own labels, with no mapping table. Every Component stays available, and the list of Components and Options follows the Step's role (consumer for a Source, producer otherwise).
- An empty required path part makes the Flow a Draft. Required Options are pre-added and warned about but don't block, because Camel marks some Options as required that are often supplied another way, such as through a Connection.
- Adding per-Component forms later would mean maintaining them for every Camel upgrade. Improve the generic editor instead.

## One exception: the Common group

The Component list of a Source, a Sink and an error handler opens with a group Common: File, HTTP, mail, Timer, Queue and Log, as far as the Step's side can use them. These names are kept by hand, in `shared/camel/catalogue.ts`. We allowed it because the list holds some 300 Components from A to Z, and a first-time user had to know to type "file" to find the Component nearly every first Flow starts with. The catalogue has nothing that says which Components are the usual ones.

- **It is an order, nothing more.** The group adds no Component, hides none and gives none a form of its own. The other Components follow under Other as before, and typing in the list searches all of them and ignores the groups.
- **A name the catalogue no longer has drops out of the group.** A Camel upgrade can't break the list, and nothing else reads these names.
- **Mail is two names:** IMAP for a Source and SMTP for the rest, because Camel has a Component per direction.
- **Actions keep their own start,** Assimbly's own Actions, which the catalogue marks itself.
- **Keep it to what fits without scrolling.** A longer group is the A-to-Z list again. A Component enters it only when it pushes another one out.
