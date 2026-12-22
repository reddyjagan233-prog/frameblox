$ErrorActionPreference = "Stop"
Set-Location "C:\Users\reddy\story-reels"

$jobs = @(
  @{ story = "stories\in_this_town_pizza.json";    out = "output\day2_pizza.mp4" },
  @{ story = "stories\in_this_town_coin.json";     out = "output\day3_coin.mp4" },
  @{ story = "stories\in_this_town_heart.json";    out = "output\day4_heart.mp4" },
  @{ story = "stories\in_this_town_highfive.json"; out = "output\day5_highfive.mp4" }
)

foreach ($j in $jobs) {
  Write-Host "`n=== RENDERING $($j.out) ===" -ForegroundColor Cyan
  .\.venv\Scripts\python.exe make_reel.py --mode 3d --fast --story $j.story --out $j.out --fps 24 --width 1080 --height 1920
  if ($LASTEXITCODE -ne 0) {
    throw "Failed rendering $($j.out) (exit $LASTEXITCODE)"
  }
}

Write-Host "`nALL BATCH REELS COMPLETE!" -ForegroundColor Green
