<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/**
 * Removes the pieces of uploads nobody came back for. That asks the nodes, and one of them may not answer, so it is a job of the queue and not of the
 * planner, where the schedules of all servers would wait for it. One at a time, and a short piece: what is left goes the next hour.
 */
final class ClearUploads implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    /** No new question to a node after so many seconds. The last one may take 15 more. */
    private const int SECONDS = 20;

    public int $tries = 1;

    public int $timeout = 45;

    public int $uniqueFor = 300;

    public function __construct()
    {
        $this->onQueue('low');
    }

    public function handle(): void
    {
        Tidy::uploads(microtime(true) + self::SECONDS);
    }
}
