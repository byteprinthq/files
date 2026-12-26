<?php

declare(strict_types=1);

namespace Files;

use Closure;
use GuzzleHttp\Psr7\StreamDecoratorTrait;
use GuzzleHttp\Psr7\Utils;
use Psr\Http\Message\StreamInterface;
use RuntimeException;

/** Pieces one after the other, as one body of a question. Each is opened when its turn comes, and compared with its sum while it goes by. */
final class Chain implements StreamInterface
{
    use StreamDecoratorTrait;

    /** Never used but for what the trait asks; reading goes the way below. */
    private StreamInterface $stream;

    private ?StreamInterface $now = null;

    private int $at = -1;

    private int $left = 0;

    private int $given = 0;

    private ?\HashContext $sum = null;

    /**
     * @param  list<array{size: int, sum: string}>  $pieces
     * @param  Closure(int): StreamInterface  $open
     * @param  Closure(int): void  $told  how many bytes have gone
     */
    public function __construct(private readonly array $pieces, private readonly Closure $open, private readonly Closure $told)
    {
        $this->stream = Utils::streamFor('');
    }

    public function getSize(): int
    {
        return array_sum(array_column($this->pieces, 'size'));
    }

    public function isSeekable(): bool
    {
        return false;
    }

    public function eof(): bool
    {
        return $this->given >= $this->getSize();
    }

    public function tell(): int
    {
        return $this->given;
    }

    public function read(int $length): string
    {
        while ($this->left === 0) {
            $this->finish();
            if (! isset($this->pieces[$this->at + 1])) {
                return '';
            }
            $this->at++;
            $this->left = $this->pieces[$this->at]['size'];
            $this->sum = hash_init('sha256');
            $this->now = ($this->open)($this->at);
        }
        $bytes = $this->now?->read(min($length, $this->left)) ?? '';
        if ($bytes === '') {
            throw new Refused(Rules::say('large_failed'));
        }
        hash_update($this->sum ?? throw new RuntimeException, $bytes);
        $this->left -= strlen($bytes);
        $this->given += strlen($bytes);
        if ($this->left === 0) {
            $this->finish();
        }
        ($this->told)($this->given);

        return $bytes;
    }

    private function finish(): void
    {
        if ($this->sum === null) {
            return;
        }
        $sum = hash_final($this->sum);
        $this->sum = null;
        $this->now?->close();
        $this->now = null;
        if (! hash_equals($this->pieces[$this->at]['sum'], $sum)) {
            // Somebody changed it on the server meanwhile. That is no fault of ours, so nothing for the log.
            throw new Refused(Rules::say('large_failed'));
        }
    }
}
