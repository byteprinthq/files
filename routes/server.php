<?php

use Files\FoldersController;
use Files\HelpsController;
use Files\LargeController;
use Files\OpenController;
use Files\PullController;
use Files\RevealController;
use Files\SearchController;
use Files\SharesController;
use Files\SpaceController;
use Files\Speak;
use Files\TailController;
use Files\VersionsController;
use Illuminate\Support\Facades\Route;

// /api/client/servers/{server}/extensions/files. The panel lets every person of a server through: each action checks its own rights.
// GET changes nothing here. What counts, writes into the activity log or remembers something is a POST, even when it only answers.
Route::middleware(Speak::class)->group(function (): void {
    Route::get('/', [HelpsController::class, 'about']);
    Route::post('/folders', FoldersController::class)->middleware('throttle:120,1,filesx-folders');
    Route::post('/open', [OpenController::class, 'open'])->middleware('throttle:120,1,filesx-open');
    Route::post('/piece', [OpenController::class, 'piece'])->middleware('throttle:600,1,filesx-piece');
    Route::post('/tail', TailController::class)->middleware('throttle:90,1,filesx-tail');
    Route::post('/search', SearchController::class)->middleware('throttle:60,1,filesx-search');
    Route::post('/space', SpaceController::class)->middleware('throttle:40,1,filesx-space');
    Route::post('/pull/state', [PullController::class, 'state'])->middleware('throttle:120,1,filesx-state');
    Route::post('/pull/look', [PullController::class, 'look'])->middleware('throttle:20,1,filesx-look');
    Route::post('/pull', [PullController::class, 'start'])->middleware('throttle:20,1,filesx-pull');
    Route::delete('/pull/{id}', [PullController::class, 'stop'])->where('id', '[0-9a-f-]{36}');
    Route::get('/versions', [VersionsController::class, 'index']);
    Route::delete('/versions', [VersionsController::class, 'clear']);
    Route::post('/versions/{version}/read', [VersionsController::class, 'show'])->whereNumber('version')->middleware('throttle:120,1,filesx-read');
    Route::post('/versions/{version}', [VersionsController::class, 'restore'])->whereNumber('version');
    Route::delete('/versions/{version}', [VersionsController::class, 'destroy'])->whereNumber('version');
    // Uploads in pieces. A piece may be 32 MB and more, so a fast line asks for the next address about twice a second.
    Route::get('/large', [LargeController::class, 'index']);
    Route::post('/large', [LargeController::class, 'begin'])->middleware('throttle:60,1,filesx-large');
    Route::post('/large/{id}/next', [LargeController::class, 'next'])->whereUuid('id')->middleware('throttle:1200,1,filesx-next');
    Route::post('/large/{id}/end', [LargeController::class, 'end'])->whereUuid('id')->middleware('throttle:30,1,filesx-end');
    Route::post('/large/{id}/look', [LargeController::class, 'show'])->whereUuid('id')->middleware('throttle:120,1,filesx-progress');
    Route::delete('/large/{id}', [LargeController::class, 'stop'])->whereUuid('id');
    Route::get('/shares', [SharesController::class, 'index']);
    Route::post('/shares', [SharesController::class, 'store'])->middleware('throttle:30,1,filesx-share');
    Route::delete('/shares/{id}', [SharesController::class, 'destroy'])->whereNumber('id');
    Route::post('/reveal', RevealController::class)->middleware('throttle:60,1,filesx-reveal');
    Route::put('/favourite', [HelpsController::class, 'favourite']);
    Route::post('/preview', [HelpsController::class, 'preview'])->middleware('throttle:30,1,filesx-preview');
    Route::post('/check', [HelpsController::class, 'check'])->middleware('throttle:60,1,filesx-check');
});
