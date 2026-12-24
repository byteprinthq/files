<?php

declare(strict_types=1);

namespace Files;

/** Files to start from. The owner writes them in one text: a line `=== name` begins the next one. */
final class Templates
{
    public const string FIRST = <<<'TEXT'
        === .pteroignore
        # What a backup leaves out, one line each.
        logs/
        cache/
        *.log
        *.tmp

        === notes.md
        # Notes

        ## Changed

        ## To do

        === settings.yml
        # One setting per line, spaces for what belongs together. No tabs.
        name: "example"
        enabled: true
        list:
          - one
          - two

        === settings.json
        {
          "name": "example",
          "enabled": true,
          "list": ["one", "two"]
        }

        === start.sh
        #!/bin/sh
        set -e
        cd "$(dirname "$0")"

        TEXT;

    /** @return list<array{name: string, text: string}> */
    public static function read(string $all): array
    {
        $found = [];
        foreach (preg_split('/^===[ \t]+/m', str_replace("\r\n", "\n", $all)) ?: [] as $n => $part) {
            [$name, $text] = [...explode("\n", $part, 2), ''];
            $name = trim($name);
            // What stands before the first === is a remark of the owner.
            if ($n > 0 && Path::isName($name) && count($found) < 50) {
                $found[] = ['name' => $name, 'text' => rtrim($text) === '' ? '' : rtrim($text)."\n"];
            }
        }

        return $found;
    }
}
