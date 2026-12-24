<?php

declare(strict_types=1);

namespace Files;

/** A .gz file, unpacked piece by piece. Only the end is kept: in a log that is what people look for. */
final class Unpacked
{
    private const int KEEP = 512 * 1024;

    /** A few kilobytes can unpack to gigabytes. This is where it stops. */
    private const int MOST = 256 * 1024 * 1024;

    /** Nor may it hold a PHP process for long. */
    private const int SECONDS = 4;

    /** @return array{text: string, size: int, first: int, early: bool}|null null when it is not text; `first` is the number of the first line shown */
    public static function end(string $bytes): ?array
    {
        $kept = '';
        $size = $lines = $at = 0;
        $early = false;
        $until = microtime(true) + self::SECONDS;
        // Several packed files one after the other are one file, too. There can be very many, so nothing is copied that is
        // not needed: each begins with a small piece, and the pieces grow.
        for ($all = strlen($bytes); $at < $all && ! $early;) {
            $gzip = inflate_init(ZLIB_ENCODING_GZIP);
            $offset = $at;
            $step = 256;
            do {
                $piece = @inflate_add($gzip, substr($bytes, $offset, $step));
                if ($piece === false) {
                    if ($size === 0) {
                        return null;
                    }
                    $early = true;
                    break;
                }
                $offset += $step;
                $step = min($step * 2, 16384);
                $size += strlen($piece);
                $kept .= $piece;
                if (strlen($kept) > self::KEEP * 2) {
                    $lines += substr_count($kept, "\n", 0, strlen($kept) - self::KEEP);
                    $kept = substr($kept, -self::KEEP);
                }
                $ended = inflate_get_status($gzip) === ZLIB_STREAM_END;
                $early = $size > self::MOST || microtime(true) > $until || (! $ended && $offset >= $all);
            } while (! $ended && ! $early);
            $at += max(1, inflate_get_read_len($gzip));
        }
        if (strlen($kept) > self::KEEP) {
            $lines += substr_count($kept, "\n", 0, strlen($kept) - self::KEEP);
            $kept = substr($kept, -self::KEEP);
        }
        if (strlen($kept) < $size) {
            // Begin with a whole line.
            $cut = strpos($kept, "\n");
            if ($cut !== false) {
                $lines++;
                $kept = substr($kept, $cut + 1);
            }
        }
        if (! Version::isText($kept)) {
            return null;
        }

        return ['text' => mb_scrub($kept, 'UTF-8'), 'size' => $size, 'first' => $lines + 1, 'early' => $early];
    }
}
