# Changelog

## 2.0.1

- In Arabic the two lines of a file in the list of the largest files begin on the same side
- On a phone the folder of a search result stands on a line of its own and is no longer cut off

## 2.0.0

Working with the files of a server as on your own computer.

- All folders beside the list and the editor. A folder is only loaded when it is opened
- Tabs for open files. They and texts that are not saved yet survive a reload, and closing one with changes asks first
- Two files side by side, and a field (Ctrl+P) that goes to a file by its name or does an action
- Archives (zip, jar, tar, tar.gz, gz) opened in the browser: look inside, download a single file, or put it into a folder of the server
- CSV as a table that can be edited, NBT files with values to change, SQLite databases to read, pictures, sound, video and PDF
- The end of a large log without loading all of it into the browser
- Large uploads in pieces: they go on after a break of the line, a reload or another day
- Links to one file for people without an account, with an end and a number of downloads. Switched off until the owner of the panel wants them
- New right `ext.files.share`
- With the extension Node 1.4.0: uploaded pieces are put together on the machine, the end of a log can be followed and read further up, and archives and databases are read in parts
- With Plans: five new parts. An egg whose parts were chosen by hand before keeps exactly those, so the new ones have to be switched on there
- Folders with many files get 45 seconds from us instead of the 15 of the panel, and say when that was not enough
- The first hits of a search are shown at once, also when the next folder takes long
- In a folder with ten thousand files our own questions take one or two seconds instead of twenty: fetching a file into it, the search without Node, moving versions along
- The hourly work starts no program of its own any more. It runs only when there is something to tidy, at a minute of its own

## 1.0.2

- The README says which parts need the extension Node. The lines in it that delete the tables by hand also forget the second migration, so that a new install gets its column back
- On a phone the tabs stay in one row and scroll sideways, instead of wrapping to two; the open one is brought into sight
- Pages stand sooner: the words are part of the page and no longer asked for at the panel

## 1.0.1

- Every page of the panel starts faster: the addresses of Files are only read when somebody asks for them

## 1.0.0

- With Plans: parts, size of a fetched file and days of versions per egg
- First version: search over all files, folder sizes, files from an address, earlier versions with comparison, and small helps in the file manager
- Values of keys that sound secret are covered in search hits and comparisons
- Earlier versions of files an egg hides are never kept, and all versions of a file or a server can be deleted at once
