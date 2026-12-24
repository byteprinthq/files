<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('filesx_versions', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('server_id');
            $table->unsignedInteger('user_id')->nullable();
            $table->text('path');
            // A path can be longer than an index may be.
            $table->char('place', 40);
            $table->unsignedInteger('size');
            // What it takes here, packed and encrypted.
            $table->unsignedInteger('room');
            $table->longText('body');
            $table->timestamp('created_at');
            $table->index(['server_id', 'place', 'id']);
            $table->index('created_at');
            $table->foreign('server_id')->references('id')->on('servers')->cascadeOnDelete();
            $table->foreign('user_id')->references('id')->on('users')->nullOnDelete();
        });
        Schema::create('filesx_favourites', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('server_id');
            $table->unsignedInteger('user_id');
            $table->text('path');
            $table->char('place', 40);
            $table->unique(['server_id', 'user_id', 'place']);
            $table->foreign('server_id')->references('id')->on('servers')->cascadeOnDelete();
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('filesx_favourites');
        Schema::dropIfExists('filesx_versions');
    }
};
