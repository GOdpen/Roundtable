$ErrorActionPreference = 'Stop'
if ($env:RT_STEP -eq 'archive') {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory(
        $env:RT_DIR, $env:RT_ARCHIVE, [System.IO.Compression.CompressionLevel]::Optimal, $true,
        [System.Text.Encoding]::UTF8)
} elseif ($env:RT_STEP -in @('check','shortcut')) {
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($env:RT_SHORTCUT)
    if ((Test-Path -LiteralPath $env:RT_SHORTCUT) -and ($link.TargetPath -ne $env:RT_EXE -or $link.Arguments)) {
        throw 'An unrelated shortcut already exists in the project.'
    }
    if ($env:RT_STEP -eq 'check') { return }
    $file = Get-Item -LiteralPath $env:RT_EXE
    $link.TargetPath = $file.FullName
    $link.Arguments = ''
    $link.WorkingDirectory = $file.DirectoryName
    $link.IconLocation = $file.FullName + ',0'
    $link.Description = $file.BaseName
    $link.Save()
    $saved = $shell.CreateShortcut($env:RT_SHORTCUT)
    if ($saved.TargetPath -ne $file.FullName -or $saved.Arguments -or $saved.WorkingDirectory -ne $file.DirectoryName) {
        throw 'The shortcut does not match this release.'
    }
} else {
    throw 'Please run npm run portable from the project root.'
}
