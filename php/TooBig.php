<?php

declare(strict_types=1);

namespace Files;

use RuntimeException;

final class TooBig extends RuntimeException
{
    public function __construct(public readonly int $size)
    {
        parent::__construct('The file is larger than allowed here.');
    }
}
