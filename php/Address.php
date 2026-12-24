<?php

declare(strict_types=1);

namespace Files;

use GuzzleHttp\Psr7\Uri;
use GuzzleHttp\Psr7\UriResolver;
use Illuminate\Http\Client\ConnectionException;
use Psr\Http\Message\ResponseInterface;
use Throwable;

/**
 * What lies behind an address, before anything is loaded: name and size. Wings follows no redirects and wants to know
 * the size, so both are settled here, and each step on the way is checked like the first one.
 */
final readonly class Address
{
    private const int STEPS = 6;

    private function __construct(public string $url, public string $host, public string $name, public int $size) {}

    public static function look(string $given): self
    {
        $url = $given;
        for ($step = 0; $step < self::STEPS; $step++) {
            self::allowed($url);
            $answer = self::ask('HEAD', $url);
            $status = $answer->getStatusCode();
            if (! self::leads($answer) && ($status !== 200 || (int) $answer->getHeaderLine('Content-Length') < 1)) {
                // Some hosts do not know HEAD, or are only honest with a real request. It ends after the headers.
                $answer = self::ask('GET', $url);
                $status = $answer->getStatusCode();
            }
            if (self::leads($answer)) {
                $url = (string) UriResolver::resolve(new Uri($url), new Uri($answer->getHeaderLine('Location')));

                continue;
            }
            if ($status !== 200) {
                throw new Refused(Rules::say('address_status', ['status' => $status]));
            }
            $size = (int) $answer->getHeaderLine('Content-Length');
            if ($size < 1) {
                throw new Refused(Rules::say('address_size'));
            }

            return new self($url, (string) parse_url($url, PHP_URL_HOST), self::name($answer->getHeaderLine('Content-Disposition'), $given, $url), $size);
        }

        throw new Refused(Rules::say('address_steps'));
    }

    /** The owner may have named the hosts files can come from. */
    private static function allowed(string $url): void
    {
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        $hosts = array_filter(array_map(fn (mixed $one): string => strtolower(trim((string) $one)), (array) Rules::get('pull_hosts')));
        $fits = fn (string $one): bool => str_starts_with($one, '*.') ? str_ends_with($host, substr($one, 1)) : $host === $one;
        if ($hosts !== [] && ! array_any($hosts, $fits)) {
            throw new Refused(Rules::say('address_host', ['host' => mb_substr($host, 0, 100)]));
        }
    }

    private static function leads(ResponseInterface $answer): bool
    {
        return in_array($answer->getStatusCode(), [301, 302, 303, 307, 308], true) && $answer->getHeaderLine('Location') !== '';
    }

    private static function ask(string $method, string $url): ResponseInterface
    {
        $headers = null;
        try {
            Outside::to($url, 10)->send($method, $url, ['on_headers' => function (ResponseInterface $answer) use (&$headers): void {
                $headers = $answer;
                throw new Refused('Enough.');
            }]);
        } catch (Refused $problem) {
            $headers ?? throw $problem;
        } catch (ConnectionException) {
            $headers ?? throw new Refused(Rules::say('address_silent'));
        } catch (Throwable $problem) {
            $headers ?? throw $problem;
        }

        return $headers ?? throw new Refused(Rules::say('address_silent'));
    }

    /** From the header, else from the end of the address a person gave, else from where it led. */
    public static function name(string $header, string $given, string $url): string
    {
        $names = [];
        if (preg_match("/filename\*\s*=\s*utf-8'[^']*'([^;\s]+)/i", $header, $found)) {
            $names[] = rawurldecode($found[1]);
        }
        if (preg_match('/filename\s*=\s*(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\s]+))/i', $header, $found)) {
            $names[] = stripslashes($found[1] !== '' ? $found[1] : ($found[2] ?? ''));
        }
        foreach ([$given, $url] as $address) {
            $names[] = rawurldecode(Path::name((string) parse_url($address, PHP_URL_PATH)));
        }
        foreach ($names as $name) {
            $name = trim(Path::name(str_replace('\\', '/', mb_scrub($name))));
            if (Path::isName($name)) {
                return $name;
            }
        }

        return 'download';
    }
}
