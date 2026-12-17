# Starts the live-mode backend inside WSL. Stop it with Ctrl+C.
# The Python environment is in the WSL home folder, because .venv in this repository is for Windows.

param([string]$Distro = "Ubuntu-24.04", [int]$Port = 8000)

$repo = Split-Path -Parent $PSScriptRoot
# No double quotes inside the command: Windows PowerShell does not pass them on.
$command = 'export PATH=$HOME/.local/bin:$PATH UV_PROJECT_ENVIRONMENT=$HOME/.venvs/caramel-demo PYTHONDONTWRITEBYTECODE=1; ' +
    "exec uv run --group live uvicorn backend.app:app --host 127.0.0.1 --port $Port --no-access-log --timeout-graceful-shutdown 3"

wsl.exe -d $Distro --cd $repo --exec bash -c $command
