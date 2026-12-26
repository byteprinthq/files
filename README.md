# Files

Work with the files of a server as on your own computer: folders beside the list, tabs, two files side by side, archives, tables, NBT and databases opened in the browser, large uploads that go on after a break. And search over all files, what takes the space, files from an address and earlier versions.

Made by [Zrzur](https://zrzur.com), part of [Byteprint](https://github.com/byteprinthq): extensions and a new look for Pterodactyl v2.

![Folders beside the editor, with two files open in tabs](art/desk.webp)

## What you get

- **Folders, tabs, two files side by side**: a tree of all folders beside the list and the editor, open files as tabs that survive a reload, and a field (Ctrl+P) that goes to a file by its name.
  A text that is not saved yet is kept in this window of the browser, and closing it asks first.
- **Files that are no plain text**: look into archives and take out single files, edit CSV as a table and values of NBT files, read SQLite databases, see pictures, hear sound, watch video, read PDF. All of it happens in your browser; nothing is unpacked on the server.
- **Large files**: uploads go in pieces and go on after a break, a reload or another day. The end of a large log opens without loading all of it.
- **Links to one file** for people without an account, with an end and a number of downloads, ended with one press. Switched off until the owner of the panel wants them.
- **Search** over all files of a server: names, text or both, in one folder, only some kinds of files, whole words, capital letters, regular expressions. Searching in text needs the extension Node; without it, names are searched.
  Hits appear as they are found, grouped by file with the line around them. One press opens the file in the editor at that line.
- **What takes the space**: every folder with all that is in it, the largest first, with bars, and the 50 largest files below any folder. Needs the extension Node.
- **Files from an address**: paste an https link, see name and size first, choose the folder, watch it load. The node loads the file, not your computer.
- **Earlier versions**: when a text file is saved in the panel, the one before is kept. Compare the two line by line, bring one back, or remove it.
- In the file manager: a field that finds among everything in the folder (the panel shows 250 entries), favourite folders, files opened last, new files
  from templates, copying a path, several files renamed by a pattern with the new names shown first, and a look at pictures and at the end of logs packed as `.gz`.
- In the editor: JSON, YAML and `.properties` are checked while you type and before saving, with the line of the mistake. You can save anyway.

## Every feature in pictures

### Go to a file by its name

Ctrl+P opens a field. Type a part of the name, or `>` for actions. `:` and a number goes to a line.

![A field with a file found by a part of its name](art/go.webp)

### Two files side by side

Put a second file beside the first, change both, save each on its own.

![Two settings files beside each other](art/beside.webp)

### Look into an archive

zip, jar, tar, tar.gz and gz. Open the folders in it, read a text, download one file or put it into a folder of the server.

![The contents of an archive with buttons at each file](art/archive.webp)

### Edit CSV as a table

Click a cell and type. Only the lines you change are written anew; the rest of the file stays as it was.

![Prices of a shop as a table](art/table.webp)

### Change values in NBT files

`level.dat` and other `.dat` and `.nbt` files, packed or not. Large numbers keep every digit.

![The values of a level.dat](art/nbt.webp)

### Read a database

The tables of a SQLite file, 100 rows a page, with a search. Only to read: a running server holds the file open, and a change from outside could break it.

![A table of players with a search for one name](art/database.webp)

### See the end of a large log

The last part of a file far too large for the editor. With the extension Node you can go further up and follow it.

![The last lines of a large log](art/end.webp)

### Upload large files

When the line breaks, the upload goes on by itself. After a reload choose the same file again and it goes on where it stopped.

![An upload with its progress and a button to pause](art/large.webp)

### Share one file

Choose how long and how many downloads. The link is shown once; the open links of the server are listed below, each with a button to end it.

![A new link and the open links of a server](art/share.webp)

![What a person with the link sees](art/guest.webp)

### Find things in the file manager

The field above the list looks through everything in the folder, also what the panel leaves out. The last line searches all files for the same words.

![A field above the files with three matching names and a link to search all files](art/find.webp)

### Keep folders and files close

Mark a folder as a favourite. The files opened last are listed beside the favourites.

![The file manager with a find field, favourite folders, the file opened last and links to the tools](art/manager.webp)

### Look at pictures and packed logs

See a picture without downloading it. A log packed as `.gz` is unpacked and shown from its end.

![A preview of a map picture with its size in pixels](art/picture.webp)

![A packed log shown as text after unpacking](art/log-end.webp)

### Do more with one file

The menu of a file gets earlier versions and copying the path. A folder can be made a favourite there.

![The menu of a file with the entries Earlier versions and Copy the path](art/menu.webp)

### Start from a template

Choose a template, look at its text, give the file a name. The owner of the panel writes the templates.

![Choosing a template, with its text and a name field](art/template.webp)

### Rename several files at once

Find and replace, put text before or after, change the letters or add numbers. The new names are shown before anything changes.

![Four files and their new names with a word put before each](art/rename.webp)

### Search all files

Names, text or both, in one folder or everywhere, only some kinds of files. Hits are grouped by file with the line around them; one press opens the file at that line. Searching in text needs the extension Node.

![A search for a word with hits grouped by file](art/page.webp)

### See mistakes before saving

JSON, YAML and `.properties` are checked while you type. Saving a broken file asks first, and you can save anyway.

![The editor with a note about a comma after the last entry in line 6](art/mistake.webp)

![A question before saving a file with a mistake](art/save-anyway.webp)

### Get an earlier version back

Every text file saved in the panel keeps the one before. The list shows the files that have versions.

![A list of files with the number of earlier versions](art/versions.webp)

### Compare two versions

Pick a version and compare it line by line with the file now. Bring it back or remove it.

![A list of versions and two texts side by side with one added line](art/compare.webp)

### Delete the versions

Remove all earlier versions when they should not stay readable. The files themselves stay.

![A question before deleting the earlier versions of all files](art/clear.webp)

### See what takes the space

Every folder with all that is in it, the largest first, and the largest files below it. Needs the extension Node.

![Folders with bars and a list of the largest files](art/space.webp)

### Fetch a file from an address

Paste an https link and look at it first: name, size and host. Then choose the folder. The node loads the file.

![An address with the name and size of the file and a folder to put it in](art/pull.webp)

### Set the limits

The owner of the panel sets the limits and switches parts off under Admin, Extensions.

![The settings of Files in the admin area](art/admin.webp)

### In Arabic and on a phone

<img src="art/arabic.webp" width="66%" alt="The search page in Arabic, from right to left"> <img src="art/phone.webp" width="26%" alt="The search results on a phone">

Seven languages: English, Arabic, German, French, Spanish, Russian, Chinese. The panel takes the entry in the menu ("File tools") from the package, in English. With the extension **Languages** it is translated too.
The heading of its group of rights under Users is the panel's own (`ext.files`); an extension cannot name it.

## Install

    byp install https://github.com/byteprinthq/files

You need Pterodactyl v2 and [byp](https://github.com/byteprinthq/byteprint). Without byp: take the `.byp` file from the newest release, rename it to
`.pteroext` and upload it under Admin, Extensions. The panel's scheduler (cron) has to run, as Pterodactyl asks for anyway.

Searching in text and adding up folders is work Wings cannot do. For these two install the extension **Node** as well and set up its program on the machine.
Without it everything else works, and names are still searched, folder by folder through Wings, which is slower. What Node 1.4.0 adds to the new parts:

| | Through Wings alone | With Node 1.4.0 |
|---|---|---|
| End of a large log | the last 256 KiB; the whole file passes through the panel, up to 1024 MiB | only the end is read; go further up, and follow it |
| Large uploads | the pieces are put together through the panel, up to 1024 MiB, one file at a time | put together on the machine, no such limit |
| Archives and databases | loaded into the browser, up to 128 MiB | larger ones are read in parts |

## Settings

Admin, Extensions, Files. Each part can be switched off, for all servers or for the servers of some eggs.

| Setting | At first | What it does |
|---|---|---|
| Largest file to open | 128 MiB | So much is loaded into the browser at most |
| End of a file without the program | 1024 MiB | A larger one needs the program |
| Largest upload | 0 | In MiB. 0: the upload limit of the node. A larger number allows more than that limit |
| Largest upload without the program | 1024 MiB | 0: only with the program |
| Hours to come back | 48 | Then the pieces of a broken upload are removed |
| Links | off | Switching them off ends the open ones at once |
| Longest time of a link | 30 days | Every link has an end |
| Most downloads of a link | 50 | |
| Most hits | 500 | A search ends when it has found this many |
| Seconds | 20 | How long a search may take. It keeps one PHP process busy for that time |
| Folders without the program | 300 | How many folders the slower search opens |
| Largest file from an address | 2048 MiB | 0: no limit but the server's disk |
| Only from these hosts | none | `example.com` or `*.example.com`. Empty: every public host |
| Versions of one file | 20 | The oldest goes first |
| Largest file with versions | 1024 KiB | Larger files are saved as usual, without a version |
| Most for one server | 20 MiB | As packed in the database |
| Days | 30 | Older versions are deleted, once an hour. 0: until another limit is reached |
| Largest preview | 8 MiB | The panel holds the file in memory for a moment |
| Templates | five small ones | A line `=== name` begins a new one, its text follows |

Wings loads files from addresses unless its owner forbids it: `api.disable_remote_download: true` in `/etc/pterodactyl/config.yml` switches it off for the whole machine.

## With Plans

Plans can set, for each egg: which parts there are (folders and tabs, other files, the end of large files, large uploads, links, search, space, fetching from an address, earlier versions, the helps in the file manager), the largest fetched file in MB, and for how many days a version is kept. The stricter of the plan and the settings here counts. A version keeps the days it was made with, also when the plan is shortened later. Where File tools is closed, the file manager is the panel's own again, saving makes no versions, and the versions that exist stay until their time is up.

## Rights

The owner of a server and administrators may do everything, and a subuser gets the five new rights under Users like the panel's own. Each of them also needs the panel's own right for the same thing:

| Right | Allows | Needs as well |
|---|---|---|
| `ext.files.search` | search | list files; for text, read file contents |
| `ext.files.space` | see what takes the space | list files |
| `ext.files.pull` | fetch from an address | create and update files |
| `ext.files.versions` | see and compare earlier versions | read file contents; to bring one back, update files; to remove one or all, delete files |
| `ext.files.share` | make and end links to single files | read file contents |

The small helps need no right of their own, only the panel's. Files an egg hides (`file_denylist`) appear nowhere: not in a search, not in the sizes, not in the versions.
Versions of such files are not kept, and those from before the egg hid them are deleted within the hour.
Where an egg hides files, "What takes the space" needs a program that can leave them out. With an older one it shows nothing at all, because a sum would tell that something is there.

Searching text, looking into files, fetching, bringing back and deleting versions are written into the server's activity log. What was searched for is not, and of an address only the host, because both can hold a key.

## Limits

- **Files of strangers are hostile until shown otherwise.** Archives, NBT, CSV and databases are read in a worker of your browser with limits on size, depth, number and time, never by the panel. HTML is shown as text, SVG only as a picture, PDF only when it is one. Nothing in a file runs in the page of the panel.
- rar, 7z, xz and encrypted archives are not opened. SQLite is only read, also when the server is off. What lies in its `-wal` file is seen, too.
- NBT can be changed up to 4 MiB as packed. A running server writes these files itself: stop it first.
- Texts that are not saved lie in this window of the browser and are gone when it is closed. The browser asks before that.
- A large upload needs room for twice the file while its pieces are put together. They lie in the folder `.files-uploads` of the server until then. What nobody came back for is removed once an hour, by one short job of the queue; a machine that does not answer is asked again the next hour. Wings writes each piece into the activity log by itself; the finished file has a line of its own.
- With Node, a server that was never started cannot get a large upload into its main folder: the folder belongs to the machine until the first start. The page says so.
- A download cannot go on after a break: Wings has no way to send only the rest of a file.
- A link gives the file as it is when somebody downloads it. It ends when the person who made it loses the right to read the file, and it works for whoever has it. The panel keeps only a fingerprint of it, so it cannot be shown again. The download itself comes from the machine, not from the panel: its address, which works once and for two minutes, contains the whole path of the file and the ids of the server and of the person who made the link. So a guest can read in which folder the file lies. Switched on, links are there for every server; with Plans, or by taking the right away, for fewer.
- Two people who edit the same file at once are not brought together. In the file beside and in NBT files you are asked when the file was changed meanwhile; the panel's own editor, also with a CSV table, writes over it, and the text before stays under Earlier versions.
- Versions are made when a file is saved **through the panel**. What is changed over SFTP, by the game or by a plugin is not seen, nor what an upload or a file from an address replaces.
- Versions are for text. They lie packed and encrypted in the panel's database, because settings files hold passwords.
- **Old contents stay readable.** A password that is taken out of a file is still in its earlier versions, for everybody with the right to see them, until their days are over. "Delete all earlier versions" removes them at once, for one file or for the server.
- **Passwords are covered.** In search hits and comparisons the value of a key that sounds secret (password, secret, token, key, webhook and the like, in properties, YAML, JSON, TOML, ini and `.env`) reads "hidden". "Show" opens one line for people who may read the file, and that is written into the activity log. When a covered value differs between two versions, it says "changed".
  It goes by the name of the key: a password in a sentence or under a harmless name is not recognised. Of a secret over several lines a search hit knows only its own line.
  The editor shows the file as it is, as the panel always does.
- When renaming many files breaks off, the versions follow the files that really have their new names.
- Saving reads the old file first, so it takes one more request to the node.
- Wings loads three files at a time for a server and needs the host to say how large the file is. Many pages and archives made on the fly do not.
- Addresses inside private networks are refused, by the panel and by Wings. The panel follows redirects and checks each step; Wings follows none and checks the address again when it connects (seen with Wings 1.13.6).
- Wings does not say why a download failed. The page sees only that the file is missing or too short.
- The size of a folder is kept for one minute. "Count again" asks anew. Only one count runs at a time on a server.
- A preview of a `.gz` file stops after 4 seconds or 256 MiB and says so. 30 previews a minute per person.
- YAML is checked by the panel's own reader, which is stricter than some games.
- A folder with ten thousand files: this extension searches it in seconds, but the panel's own list of it is slow, because Wings opens every file to name its kind. On a busy machine that can take longer than the 15 seconds the panel waits. The field above the list has the names only once the list is there; the search over all files does not wait for it.
- A subuser who may list files sees the entry "File tools" even without one of these rights. The page then says that nothing is switched on. The panel's package format cannot say "one of these rights".
- Files opened last are kept in the browser, not in the panel.

## What leaves your panel

Only what you ask for: with "From an address" the panel asks the host in the link for name and size, and the node loads the file from there. Both hosts see your machines' addresses, not yours.
Nothing else leaves, and nothing goes to us.

## Remove it

    byp remove files

Removing the extension touches no file of a server. Favourites and earlier versions stay in the panel's database, as with every extension of the panel.
`DROP TABLE filesx_pieces, filesx_uploads, filesx_shares, filesx_versions, filesx_favourites;` and `DELETE FROM migrations WHERE migration LIKE '%filesx%';` remove them.

## Build it yourself

    byp dev

Tests: `node tests/units.ts` needs nothing. `node tests/desk.ts`, `node tests/formats.ts` and `node tests/large.ts` neither. `tests/units.php`, `tests/desk.php` and `tests/panel.php` run inside a test panel; the last two need a real node and make a server, an egg and people of its own.
It asks nothing outside: fetching from an address is only tried when `FILES_TEST_URL` names a file on an https host of yours that panel and Wings accept.
Not on a panel people use.

## Made by Zrzur

This is part of [Byteprint](https://github.com/byteprinthq), a volunteer project by [Zrzur](https://zrzur.com), the open-source group chat for friends and communities.
Questions and wishes: the issues here, or the [Zrzur server](https://zrzur.cc/zrzur).

## Licence

[PolyForm Perimeter 1.0.0](LICENSE). Copyright (c) 2026 [Zrzur](https://zrzur.com). In plain words (the licence itself is what counts):

- You may use it for free, also on a panel you earn money with.
- You may read the code, change it for yourself, and send changes back.
- You may not sell it, sell a changed version, or offer something in its place, not even for free.
- The notice with our name stays in every copy.
- Parts that came from others keep their own licence. They are named in the file.

The source is open to read; it is not "open source" in the sense of the Open Source Initiative, because of the third point.
