<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Large files on their way. The bytes themselves lie on the server, in .files-uploads/<id>.
        Schema::create('filesx_uploads', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->unsignedInteger('server_id');
            // Empty when the person is gone: the pieces are still there, and the hourly work has to know of them.
            $table->unsignedInteger('user_id')->nullable();
            $table->text('path');
            $table->char('place', 40);
            $table->unsignedBigInteger('size');
            $table->unsignedBigInteger('modified')->nullable();
            $table->unsignedInteger('piece');
            $table->boolean('replace')->default(false);
            // open, joining or failed. One that is done has no line any more.
            $table->string('state', 10)->default('open');
            $table->string('job', 80)->nullable();
            $table->string('problem', 500)->nullable();
            $table->timestamps();
            $table->index(['server_id', 'user_id']);
            $table->index('updated_at');
            $table->foreign('server_id')->references('id')->on('servers')->cascadeOnDelete();
            $table->foreign('user_id')->references('id')->on('users')->nullOnDelete();
        });
        Schema::create('filesx_pieces', function (Blueprint $table): void {
            $table->uuid('upload_id');
            $table->unsignedInteger('number');
            $table->char('sum', 64);
            $table->primary(['upload_id', 'number']);
            $table->foreign('upload_id')->references('id')->on('filesx_uploads')->cascadeOnDelete();
        });
        Schema::create('filesx_shares', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('server_id');
            $table->unsignedInteger('user_id');
            $table->text('path');
            // Only a mark of the secret in the address. Who reads the database has no link yet.
            $table->char('mark', 64)->unique();
            $table->unsignedInteger('most');
            $table->unsignedInteger('used')->default(0);
            $table->timestamp('until')->index();
            $table->timestamp('last_at')->nullable();
            $table->timestamp('created_at');
            $table->index('server_id');
            $table->foreign('server_id')->references('id')->on('servers')->cascadeOnDelete();
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('filesx_shares');
        Schema::dropIfExists('filesx_pieces');
        Schema::dropIfExists('filesx_uploads');
    }
};
