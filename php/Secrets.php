<?php

declare(strict_types=1);

namespace Files;

use Pterodactyl\Models\Server;

/**
 * Finds passwords and keys in lines of settings, so that a list of hits or a comparison does not show them to whoever looks
 * over the shoulder. In place of a value stands a seal: two signs with letters between them that are the same for the same
 * value and say nothing else. The page draws a word there. A person who may read the file asks for the value line by line.
 */
final class Secrets
{
    public const string SIGN = "\u{FFFC}";

    /** Names that always mean a secret. */
    private const string STRONG = 'pass(?:word|wd|phrase|code|wort)?s?|pwd|secret|token|webhook|credential|gslt|api[_.-]?key|private[_.-]?key|auth[_.-]?key|mot[_.-]?de[_.-]?passe|contraseña|пароль';

    /** Shapes that are a secret wherever they stand. */
    private const array SHAPES = [
        '~(?<=://)[^\s/@"\']*:[^\s/@"\']+(?=@)~',
        '~/api/webhooks/\K[\w-]+/[\w-]+~',
        '~\beyJ[\w-]{6,}\.[\w-]{6,}(?:\.[\w-]*)?~',
        '~\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abeprs]-[\w-]{10,}|sk[-_][\w-]{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|cfxk_\w{10,}|ptl[acr]_\w{20,}|[MNO][\w-]{22,28}\.[\w-]{6}\.[\w-]{27,})~',
        '~\b(?:Bearer|Basic)\s+\K[\w.+/=-]{8,}~i',
        '~\bIDENTIFIED\s+BY\s+[\'"]\K[^\'"]+~i',
    ];

    private readonly string $key;

    public function __construct(Server $server)
    {
        $this->key = config()->string('app.key').$server->uuid;
    }

    /** A whole file or version, line by line. The number of lines stays the same. */
    public function text(string $text): string
    {
        $all = '';
        foreach ($this->lines($text) as [$line, $end, $spans]) {
            $all .= $this->sealed($line, $spans).$end;
        }

        return $all;
    }

    /** @return array{text: string, values: list<string>}|null one line as it is, and what was sealed in it */
    public function line(string $text, int $number): ?array
    {
        foreach ($this->lines($text) as $n => [$line, , $spans]) {
            if ($n === $number - 1) {
                return ['text' => mb_substr(mb_scrub($line), 0, 4000), 'values' => array_map(fn (array $span): string => mb_scrub(substr($line, $span[0], $span[1] - $span[0])), $spans)];
            }
        }

        return null;
    }

    /**
     * A hit of the search: one line, with the place of the match counted in characters.
     *
     * @param  array<string, mixed>  $hit
     * @return array<string, mixed>
     */
    public function hit(array $hit): array
    {
        if (! is_string($hit['text'] ?? null)) {
            return $hit;
        }
        $line = $hit['text'];
        $from = strlen(mb_substr($line, 0, (int) $hit['from']));
        $to = strlen(mb_substr($line, 0, (int) $hit['to']));
        $spans = self::spans($line)[0];
        // The program cuts long lines. When the name of a value is cut off, a long run of signs is all there is to go by.
        if ($hit['from'] >= 60 && preg_match('~^[^\s"\',;<>]{20,}~', $line, $run)) {
            $spans = self::merged([...$spans, [0, strlen($run[0])]]);
        }
        if ($spans === []) {
            return ['text' => str_replace(self::SIGN, ' ', $line)] + $hit;
        }
        $length = strlen(self::SIGN) * 2 + 12;
        $moved = function (int $at, bool $start) use ($spans, $length): int {
            $move = 0;
            foreach ($spans as [$a, $b]) {
                if ($at >= $b) {
                    $move += $length - ($b - $a);
                } elseif ($at > $a || (! $start && $at === $b)) {
                    // Inside: the whole seal is the match. Nothing says where in the value it was.
                    return $start ? $a + $move : $a + $move + $length;
                }
            }

            return $at + $move;
        };
        $sealed = $this->sealed($line, $spans);

        return ['text' => $sealed, 'from' => mb_strlen(substr($sealed, 0, $moved($from, true))), 'to' => mb_strlen(substr($sealed, 0, $moved($to, false)))] + $hit;
    }

    /** @return iterable<int, array{string, string, list<array{int, int}>}> each line, what ends it, and the secrets in it */
    private function lines(string $text): iterable
    {
        $parts = preg_split('~(\r\n|\n|\r)~', $text, -1, PREG_SPLIT_DELIM_CAPTURE) ?: [];
        // What goes on over several lines: "yaml" by its indentation, else until this expression fits.
        $open = null;
        for ($n = 0; $n < count($parts); $n += 2) {
            $line = $parts[$n];
            $indent = strspn($line, " \t");
            $content = [[$indent, strlen(rtrim($line))]];
            $spans = [];
            if (is_int($open)) {
                if (trim($line) === '') {
                    yield [$line, $parts[$n + 1] ?? '', []];

                    continue;
                }
                if ($indent > $open || ($indent === $open && str_starts_with(ltrim($line), '- '))) {
                    yield [$line, $parts[$n + 1] ?? '', $content];

                    continue;
                }
                $open = null;
            }
            if (is_string($open)) {
                $ends = preg_match($open, $line) === 1;
                $open = $ends ? null : $open;
                yield [$line, $parts[$n + 1] ?? '', trim($line) === '' ? [] : $content];

                continue;
            }
            if (preg_match('~-----BEGIN [A-Z ]*PRIVATE KEY-----(?!.*-----END)~', $line)) {
                $open = '~-----END [A-Z ]*PRIVATE KEY-----~';
            } else {
                [$spans, $on] = self::spans($line);
                $open = match ($on) {
                    'block' => $indent,
                    'next' => '~(?<!\\\\)$~D',
                    '"""', "'''" => '~'.$on.'~',
                    default => null,
                };
            }
            yield [$line, $parts[$n + 1] ?? '', $spans];
        }
    }

    /** @return array{list<array{int, int}>, string|null} from and to in bytes, and how it goes on in the next line */
    private static function spans(string $line): array
    {
        $spans = [];
        $on = null;
        // Places are counted in bytes, so an old encoding is only made harmless, not turned into another.
        $line = mb_check_encoding($line, 'UTF-8') ? $line : (string) preg_replace('~[\x80-\xff]~', 'x', $line);
        // name = value, "name": "value", name: 'value'. The value ends with its quotes, or without them with the line.
        $names = '~(?<![\p{L}\w.$-])(?<q>\\\\*["\'])?(?<name>[\p{L}\w.$-]++)(?(q)\k<q>)\s*(?:=>|[:=])\s*(?<value>"""|\'\'\'|\\\\+"(?:.*?)\\\\+"|"(?:[^"\\\\]|\\\\.)*+"|\'(?:[^\'\\\\]|\\\\.|\'\')*+\'|(?(q)[^,}\]\s]+|\S.*)|$)~u';
        $at = 0;
        while (($fits = preg_match($names, $line, $found, PREG_OFFSET_CAPTURE | PREG_UNMATCHED_AS_NULL, $at)) !== 0) {
            if ($fits === false) {
                // Too much for the expression, such as megabytes in one line. Then nothing of it is shown.
                return [[[0, strlen($line)]], null];
            }
            [$value, $start] = $found['value'];
            $name = (string) $found['name'][0];
            $how = self::sounds($name);
            // Behind a name that is no secret another one can follow in the same line.
            $at = $how === null ? $found['name'][1] + strlen($name) + 1 : max($start + strlen($value), $found['name'][1] + strlen($name) + 1);
            if ($how !== null && ($value === '' || preg_match('~^(?:[|>][+-]?\d?|[\[{])\s*$~', $value))) {
                $on = $how === 'strong' || preg_match('~^[|>]~', $value) ? 'block' : null;
            } elseif ($how !== null && ($value === '"""' || $value === "'''")) {
                $on = str_contains(substr($line, $start + 3), $value) ? null : $value;
                $spans[] = [$start + 3, strlen(rtrim($line))];
            } elseif ($how !== null) {
                $quote = preg_match('~^\\\\*["\']~', $value, $quotes) && str_ends_with($value, $quotes[0]) && strlen($value) >= 2 * strlen($quotes[0]) ? strlen($quotes[0]) : 0;
                $inner = substr($value, $quote, strlen($value) - 2 * $quote);
                if (self::holds($name, rtrim($inner))) {
                    $spans[] = [$start + $quote, $start + $quote + strlen(rtrim($inner))];
                    $on = $quote === 0 && preg_match('~(?<!\\\\)(?:\\\\\\\\)*\\\\$~', $line) ? 'next' : null;
                }
            }
            if ($at >= strlen($line)) {
                break;
            }
        }
        // rcon.password "value" and sv_password value, as consoles write it, and <password>value</password>.
        foreach (['~^\s*[+-]*(?:set[as]?\s+)?[\w.]*(?:'.self::STRONG.')\s+"\K[^"]+~iu', '~^\s*(?:set[as]?\s+)?\w*[._][\w.]*(?:'.self::STRONG.')\s+\K[^\s"=:]\S*(?=\s*$)~iu', '~(?<!\S)[+-]{1,2}[\w.-]*(?:'.self::STRONG.')\s+"?\K[^\s"]+~iu', '~<[\w:.-]*(?:'.self::STRONG.')[^<>]*>\K[^<]+(?=<)~iu', ...self::SHAPES] as $shape) {
            if (preg_match_all($shape, $line, $all, PREG_OFFSET_CAPTURE)) {
                foreach ($all[0] as [$value, $start]) {
                    if (trim($value) !== '') {
                        $spans[] = [$start, $start + strlen($value)];
                    }
                }
            }
        }

        return [self::merged($spans), $on];
    }

    private static function sounds(string $name): ?string
    {
        $words = mb_strtolower((string) preg_replace('~(?<=\p{Ll})(?=\p{Lu})~u', '_', $name));
        if (preg_match('~(?:'.self::STRONG.')~u', $words) && ! preg_match('~(?:com|by|tres|sur|over|under)pass~', $words)) {
            return 'strong';
        }

        return preg_match('~(?:^|[._$-])(?:keys?|auth)$~u', $words) ? 'weak' : null;
    }

    /** Whether something worth hiding stands there. "max-tokens: 5" and "require-password: true" are plain settings. */
    private static function holds(string $name, string $value): bool
    {
        if ($value === '' || preg_match('~^(?:true|false|null|none|yes|no|on|off|\~)[,;]?$~i', $value)) {
            return false;
        }

        return ! (is_numeric($value) && preg_match('~(?:^|[._-]|(?<=[a-z])(?=[A-Z]))(?i:max|min|count|limit|length|size|time|timeout|expir\w*|ttl|interval)(?:s?$|[._-]|(?=[A-Z]))~', $name));
    }

    /**
     * @param  list<array{int, int}>  $spans
     * @return list<array{int, int}>
     */
    private static function merged(array $spans): array
    {
        sort($spans);
        $all = [];
        foreach ($spans as [$from, $to]) {
            $last = array_key_last($all);
            if ($last !== null && $from <= $all[$last][1]) {
                $all[$last][1] = max($all[$last][1], $to);
            } elseif ($to > $from) {
                $all[] = [$from, $to];
            }
        }

        return $all;
    }

    /** @param list<array{int, int}> $spans */
    private function sealed(string $line, array $spans): string
    {
        $all = '';
        $at = 0;
        foreach ($spans as [$from, $to]) {
            $all .= str_replace(self::SIGN, ' ', substr($line, $at, $from - $at)).self::SIGN.substr(hash_hmac('sha256', substr($line, $from, $to - $from), $this->key), 0, 12).self::SIGN;
            $at = $to;
        }

        return $all.str_replace(self::SIGN, ' ', substr($line, $at));
    }
}
