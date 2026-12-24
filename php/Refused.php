<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/** Expected, so not for the log of the panel: an address that cannot be used. The message is a sentence for people. */
final class Refused extends RuntimeException implements ShouldntReport
{
    public function render(): JsonResponse
    {
        return new JsonResponse(['message' => $this->getMessage()], 422);
    }
}
