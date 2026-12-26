<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use IntlDateFormatter;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Services\Nodes\NodeJwt;
use Throwable;

/** The page behind a link, for people without an account. No scripts, nothing from other addresses, nothing for search engines. */
final class GuestController
{
    private const array LANGUAGES = ['en' => 'en', 'ar' => 'ar', 'de' => 'de', 'fr' => 'fr', 'es' => 'es', 'ru' => 'ru', 'zh' => 'zh-Hans'];

    public function show(Request $request, string $key): Response
    {
        $this->speak($request);
        $share = Share::at($key);
        if ($share === null || $share->server === null) {
            return $this->page('gone', [], 404);
        }
        try {
            $size = NodeFile::size($share->server, $share->path);
        } catch (Throwable) {
            return $this->page('away', [], 503);
        }
        if ($size === null) {
            return $this->page('gone', [], 404);
        }

        // The press leads on to the machine with the file, and a browser asks this rule about that, too.
        return $this->page('file', [
            // Signs that turn the direction of a text could make "exe.png" out of "gnp.exe".
            'name' => preg_replace('~[\p{Cc}\p{Cf}]~u', '', Path::name($share->path)) ?? '',
            'size' => self::size($size),
            'left' => $share->most - $share->used,
            'until' => (string) IntlDateFormatter::create(app()->getLocale(), IntlDateFormatter::LONG, IntlDateFormatter::SHORT, 'UTC')?->format($share->until).' UTC',
        ], 200, "'self' ".$share->server->node->getConnectionAddress());
    }

    public function load(Request $request, string $key, NodeJwt $jwt): Response|RedirectResponse
    {
        $this->speak($request);
        $share = Share::at($key);
        if ($share === null || $share->server === null || $share->user === null) {
            return $this->page('gone', [], 404);
        }
        try {
            // Looked at before it counts: a link whose file is away for a moment does not lose a download.
            $size = NodeFile::size($share->server, $share->path);
        } catch (Throwable) {
            return $this->page('away', [], 503);
        }
        if ($size === null || ! $share->take()) {
            return $this->page('gone', [], 404);
        }
        Activity::event('server:files.shared')->subject($share->server)->property(['file' => '/'.$share->path])->log();

        // Good for one download and two minutes. It says nothing of the link itself.
        return $this->closed(new RedirectResponse(OpenController::address($share->server, $share->path, $share->user, $jwt), 303));
    }

    private function speak(Request $request): void
    {
        app()->setLocale(self::LANGUAGES[$request->getPreferredLanguage(array_keys(self::LANGUAGES)) ?? 'en'] ?? 'en');
    }

    public static function size(int $bytes): string
    {
        $step = $bytes > 0 ? min(4, (int) floor(log($bytes, 1024))) : 0;

        return number_format($bytes / 1024 ** $step, $step > 0 && $bytes / 1024 ** $step < 100 ? 1 : 0).' '.['B', 'KiB', 'MiB', 'GiB', 'TiB'][$step];
    }

    /** @param array<string, mixed> $values */
    private function page(string $what, array $values, int $status, string $form = "'none'"): Response
    {
        $style = (string) file_get_contents(__DIR__.'/../resources/guest.css');
        $answer = response()->view('ext-files::guest', ['what' => $what, 'style' => $style] + $values, $status);
        $answer->headers->set('Content-Security-Policy', "default-src 'none'; style-src 'sha256-".base64_encode(hash('sha256', $style, true))."'; base-uri 'none'; form-action $form; frame-ancestors 'none'");

        return $this->closed($answer);
    }

    /**
     * @template T of Response|RedirectResponse
     *
     * @param  T  $answer
     * @return T
     */
    private function closed(Response|RedirectResponse $answer): Response|RedirectResponse
    {
        foreach (['X-Robots-Tag' => 'noindex, nofollow, noarchive', 'Referrer-Policy' => 'no-referrer', 'X-Content-Type-Options' => 'nosniff', 'X-Frame-Options' => 'DENY', 'Cache-Control' => 'private, no-store'] as $name => $value) {
            $answer->headers->set($name, $value);
        }

        return $answer;
    }
}
