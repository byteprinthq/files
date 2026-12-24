<?php

declare(strict_types=1);

namespace Files;

use Generator;
use Pterodactyl\Contracts\Files\ListsDirectories;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Models\Server;

/** Names only, one folder after the other through Wings, for a node without the program. The upper folders come first. */
final readonly class SlowSearch
{
    public function __construct(private ListsDirectories $folders, private Server $server, private Hidden $hidden) {}

    /**
     * @param  array<string, mixed>  $question
     * @return Generator<int, array<string, mixed>, mixed, array<string, mixed>> hits like the ones of the program
     */
    public function names(array $question, int $most): Generator
    {
        $matcher = self::matcher($question);
        $until = microtime(true) + $question['seconds'];
        $queue = [$question['folder']];
        abort_if($question['folder'] !== '' && ($this->hidden->has($question['folder'], true) || NodeFile::entry($this->server, $question['folder']) === null), 404, Rules::say('no_folder'));
        $hits = $files = $left_out = 0;
        for ($n = 0; $n < count($queue); $n++) {
            if ($n >= $most || microtime(true) > $until) {
                return ['hits' => $hits, 'files' => $files, 'left_out' => $left_out, 'early' => $n >= $most ? 'folders' : 'time', 'folders' => $n];
            }
            try {
                $entries = $this->folders->list($this->server, '/'.$queue[$n]);
            } catch (DaemonConnectionException $problem) {
                // One folder that cannot be read does not end the search. A node that does not answer does.
                if ($n === 0 || $problem->getStatusCode() === 504) {
                    throw $problem;
                }
                $left_out++;

                continue;
            }
            foreach ($entries as $entry) {
                $name = (string) ($entry['name'] ?? '');
                $path = Path::join($queue[$n], $name);
                $folder = ! ($entry['file'] ?? true);
                if ($name === '' || $this->hidden->has($path, $folder)) {
                    continue;
                }
                // Never through a link: it could lead round in a circle.
                if ($folder && ! ($entry['symlink'] ?? false)) {
                    $queue[] = $path;
                }
                $files += $folder ? 0 : 1;
                $wanted = $question['only'] === [] || (! $folder && array_any($question['only'], fn (string $only): bool => Path::fits($path, $only)));
                if ($wanted && self::matches($matcher, $name)) {
                    if ($hits >= $question['hits']) {
                        return ['hits' => $hits, 'files' => $files, 'left_out' => $left_out, 'early' => 'hits', 'folders' => $n + 1];
                    }
                    $hits++;
                    yield ['path' => $path, 'folder' => $folder, 'size' => $folder ? 0 : (int) ($entry['size'] ?? 0), 'modified' => (int) strtotime((string) ($entry['modified'] ?? ''))];
                }
            }
        }

        return ['hits' => $hits, 'files' => $files, 'left_out' => $left_out, 'early' => null, 'folders' => count($queue)];
    }

    /** @param array<string, mixed> $question */
    public static function matcher(array $question): string
    {
        $text = $question['pattern'] ? (string) $question['text'] : preg_quote((string) $question['text']);
        // Bounded by a sign nobody types, so nothing in the pattern can end it.
        $matcher = "\x01".($question['whole_words'] ? '(?<!\w)(?:'.$text.')(?!\w)' : $text)."\x01u".($question['same_case'] ? '' : 'i');
        abort_if(str_contains($text, "\x01") || @preg_match($matcher, '') === false, 422, Rules::say('bad_pattern'));

        return $matcher;
    }

    private static function matches(string $matcher, string $name): bool
    {
        $found = @preg_match($matcher, mb_scrub($name));
        // A pattern that runs wild is stopped by PHP; going on would do that for every file.
        abort_if($found === false, 422, Rules::say('bad_pattern'));

        return $found === 1;
    }
}
