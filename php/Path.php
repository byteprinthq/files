<?php

declare(strict_types=1);

namespace Files;

/** Names and paths. Nothing in here asks the node or the database. */
final class Path
{
    /** A path from the server's own root, without a slash in front. '' is the root itself. Nothing leads out of it. */
    public static function clean(string ...$parts): string
    {
        $path = [];
        foreach (explode('/', implode('/', $parts)) as $part) {
            if ($part === '..') {
                array_pop($path);
            } elseif ($part !== '' && $part !== '.') {
                $path[] = $part;
            }
        }

        return implode('/', $path);
    }

    public static function parent(string $path): string
    {
        $cut = strrpos($path, '/');

        return $cut === false ? '' : substr($path, 0, $cut);
    }

    public static function name(string $path): string
    {
        $cut = strrpos($path, '/');

        return $cut === false ? $path : substr($path, $cut + 1);
    }

    public static function join(string $folder, string $name): string
    {
        return $folder === '' ? $name : "$folder/$name";
    }

    /** A name a new file can have. */
    public static function isName(string $name): bool
    {
        return $name !== '' && $name !== '.' && $name !== '..' && strlen($name) <= 255 && ! preg_match('~[/\x00-\x1f\x7f]~', $name);
    }

    /**
     * `*.yml`, `{*.yml,*.json}` and `logs/*` as one expression. A pattern without a slash is about the name alone.
     * Capital letters do not matter. ** goes through folders, * does not.
     */
    public static function fits(string $path, string $pattern): bool
    {
        $whole = str_contains($pattern, '/');

        return preg_match('~^'.self::expression(ltrim($pattern, '/')).'$~isDu', $whole ? $path : self::name($path)) === 1;
    }

    private static function expression(string $pattern): string
    {
        $all = '';
        $open = 0;
        foreach (preg_split('~(\*\*/|\*\*|[*?{},])~', $pattern, -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY) ?: [] as $part) {
            if ($part === '{') {
                $open++;
                $all .= '(?:';
            } elseif ($part === '}' && $open > 0) {
                $open--;
                $all .= ')';
            } else {
                $all .= match (true) {
                    $part === '**/' => '(?:.*/)?',
                    $part === '**' => '.*',
                    $part === '*' => '[^/]*',
                    $part === '?' => '[^/]',
                    $part === ',' && $open > 0 => '|',
                    default => preg_quote($part, '~'),
                };
            }
        }

        return $all.str_repeat(')', $open);
    }
}
