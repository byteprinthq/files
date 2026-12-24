<?php

declare(strict_types=1);

namespace Files;

use Generator;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Node\Trouble;
use Pterodactyl\Contracts\Files\ListsDirectories;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Facades\Extensions;
use Pterodactyl\Models\Server;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/** Hits go to the browser one line of JSON each, as they are found. The last line is `end` or `problem`. */
final class SearchController
{
    /** The page says so when a file has this many. */
    private const int PER_FILE = 100;

    public function __invoke(Request $request, Server $server, ListsDirectories $folders): StreamedResponse
    {
        $question = $request->validate([
            'text' => ['required', 'string', 'max:300', 'not_regex:/[\r\n\x00]/'],
            'look_in' => ['required', Rule::in(['names', 'text', 'both'])],
            'folder' => ['nullable', 'string', 'max:2048'],
            'only' => ['nullable', 'array', 'max:40'],
            'only.*' => ['string', 'min:1', 'max:200'],
            'same_case' => ['boolean'],
            'whole_words' => ['boolean'],
            'pattern' => ['boolean'],
        ]);
        $question = ['folder' => Path::clean((string) ($question['folder'] ?? '')), 'only' => array_values($question['only'] ?? [])] + $question
            + ['same_case' => false, 'whole_words' => false, 'pattern' => false];
        Rules::need($request->user(), $server, 'search', 'file.read', ...($question['look_in'] === 'names' ? [] : ['file.read-content']));
        abort_if(Hidden::of($server)->has($question['folder'], true), 404, Rules::say('no_folder'));
        $question += ['hits' => Rules::number('search_hits'), 'seconds' => min(45, Rules::number('search_seconds'))];

        [$program] = Helper::of($server, 'search');
        abort_if($program === null && $question['look_in'] === 'text', 422, Rules::say('names_only'));
        if ($program !== null && $question['look_in'] !== 'names') {
            // Shows lines of files, so it is written down like opening one. Not what was looked for: that may be a password.
            Activity::event('files:search')->subject($server)->property('folder', '/'.$question['folder'])->log();
        }
        $hits = $program !== null
            ? $program->search($question + ['per_file' => self::PER_FILE, 'except' => Extensions::isAvailable('trash') ? ['/.trash'] : []])
            : (new SlowSearch($folders, $server, Hidden::of($server)))->names($question, Rules::number('search_folders'));

        return new StreamedResponse(fn () => $this->send($hits, new Secrets($server)), headers: ['Content-Type' => 'application/x-ndjson', 'Cache-Control' => 'no-store', 'X-Accel-Buffering' => 'no']);
    }

    /** @param Generator<int, array<string, mixed>, mixed, array<string, mixed>> $hits */
    private function send(Generator $hits, Secrets $secrets): void
    {
        $say = function (array $line): void {
            echo json_encode($line, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE), "\n";
        };
        $waiting = 0;
        $last = microtime(true);
        $push = function () use (&$waiting, &$last): void {
            if (ob_get_level() > 0) {
                ob_flush();
            }
            flush();
            [$waiting, $last] = [0, microtime(true)];
        };
        try {
            foreach ($hits as $hit) {
                $say($secrets->hit($hit));
                // A packet for each hit would be slow with thousands of them.
                if (++$waiting >= 40 || $last < microtime(true) - 0.1) {
                    $push();
                    if (connection_aborted()) {
                        return;
                    }
                }
            }
            $say(['end' => $hits->getReturn()]);
        } catch (Throwable $problem) {
            $known = $problem instanceof Trouble || $problem instanceof HttpExceptionInterface;
            $known || report($problem);
            $detail = $problem instanceof Trouble && $problem->reason === 'pattern' ? $problem->detail : '';
            $say(['problem' => $known ? $problem->getMessage() : Rules::say('search_failed'), 'detail' => $detail]);
        }
        $push();
    }
}
