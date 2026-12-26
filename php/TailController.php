<?php

declare(strict_types=1);

namespace Files;

use GuzzleHttp\Psr7\FnStream;
use GuzzleHttp\Psr7\Utils;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Psr\Http\Message\ResponseInterface;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\Server;
use Pterodactyl\Services\Daemon\DaemonConnection;
use Throwable;

/** The end of a file, however large it is. */
final class TailController
{
    private const int MOST = 512 * 1024;

    /** Without the program all of the file goes by, and one PHP process waits for it. */
    private const int SECONDS = 25;

    public function __invoke(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'tail', 'file.read-content');
        $request->validate([
            'file' => ['required', 'string', 'max:2048'],
            'length' => ['required', 'integer', 'min:1', 'max:'.self::MOST],
            'before' => ['integer', 'min:1', 'prohibits:after'],
            'after' => ['integer', 'min:0'],
        ]);
        $path = Path::clean($request->string('file')->toString());
        abort_if($path === '' || Hidden::of($server)->has($path), 404, Rules::say('no_file'));
        $length = $request->integer('length');
        if (! $request->has('after') && ! $request->has('before')) {
            // Not again for each look while somebody follows a log.
            Activity::event('server:file.read')->subject($server)->property('file', '/'.$path)->log();
        }
        [$program, $why] = Helper::of($server, 'read');
        if ($program !== null) {
            if ($request->has('before')) {
                $from = max(0, $request->integer('before') - $length);
                $piece = $program->read($path, $from, $request->integer('before') - $from);
            } elseif ($request->has('after')) {
                $piece = $program->read($path, $request->integer('after'), $length);
                if ($piece['size'] - $request->integer('after') > $length) {
                    // More came than is shown at once: the end counts.
                    $piece = $program->read($path, -$length, $length);
                }
            } else {
                $piece = $program->read($path, -$length, $length);
            }

            return $this->answer($piece['size'], $piece['from'], $piece['bytes'], true);
        }
        abort_if($request->has('after') || $request->has('before'), 422, (string) $why);

        $lock = Cache::lock("filesx.tail.{$request->user()->id}", self::SECONDS + 10);
        abort_unless($lock->get(), 429, Rules::say('tail_already'));
        try {
            [$size, $bytes] = $this->passing($server, $path, $length);
        } finally {
            $lock->release();
        }

        return $this->answer($size, $size - strlen($bytes), $bytes, false);
    }

    private function answer(int $size, int $from, string $bytes, bool $near): JsonResponse
    {
        return new JsonResponse(['size' => $size, 'from' => $from, 'data' => base64_encode($bytes), 'near' => $near], headers: ['Cache-Control' => 'private, no-store']);
    }

    /**
     * Lets the file go by and keeps its last bytes.
     *
     * @return array{int, string}
     */
    private function passing(Server $server, string $path, int $length): array
    {
        $most = Rules::number('tail_megabytes');
        $until = microtime(true) + self::SECONDS;
        [$seen, $kept, $stopped] = [0, '', null];
        $sink = FnStream::decorate(Utils::streamFor(fopen('php://temp', 'r+b')), [
            'write' => function (string $bytes) use (&$seen, &$kept, &$stopped, $length, $until): int {
                $seen += strlen($bytes);
                $kept .= $bytes;
                if (strlen($kept) > 2 * $length + 65536) {
                    $kept = substr($kept, -$length);
                }
                if (microtime(true) > $until) {
                    $stopped = 'tail_slow';

                    return 0;
                }

                return strlen($bytes);
            },
        ]);
        try {
            DaemonConnection::forNode($server->node)->request('GET', "/api/servers/$server->uuid/files/contents", [
                'query' => ['file' => '/'.$path],
                'sink' => $sink,
                'timeout' => self::SECONDS + 5,
                'on_headers' => function (ResponseInterface $response) use ($most, &$stopped): void {
                    if ($response->getStatusCode() === 200 && (int) $response->getHeaderLine('Content-Length') > $most * 1024 * 1024) {
                        $stopped = 'tail_big';
                        throw new TooBig((int) $response->getHeaderLine('Content-Length'));
                    }
                },
            ]);
        } catch (Throwable $problem) {
            if ($stopped !== null) {
                throw new Refused(Rules::say($stopped, ['size' => $most]));
            }
            // For a folder Wings breaks off in the middle of its answer.
            if ($problem instanceof DaemonConnectionException && ! (NodeFile::entry($server, $path)['file'] ?? false)) {
                abort(404, Rules::say('no_file'));
            }
            throw $problem;
        }

        return [$seen, substr($kept, -$length)];
    }
}
