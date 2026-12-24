<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('filesx_versions', function (Blueprint $table): void {
            // The end the plan of the server gave this version when it was made. Empty: only the panel's setting counts.
            $table->timestamp('until')->nullable()->index();
        });
    }

    public function down(): void
    {
        Schema::table('filesx_versions', function (Blueprint $table): void {
            $table->dropColumn('until');
        });
    }
};
