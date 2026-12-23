# Prints the files selected in an Explorer window (or on the desktop), one JSON line per request
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
$shell = New-Object -ComObject Shell.Application
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $out = @()
  try {
    $q = $line.Split("`t"); $h = [int64]$q[0]; $docs = @()
    if ($h -eq 0) { $x = 0; $d = $shell.Windows().FindWindowSW(0, [Type]::Missing, 8, [ref]$x, 1); if ($d) { $docs += $d } }
    else {
      foreach ($w in $shell.Windows()) { if ([int64]$w.HWND -eq $h) { $docs += $w } }
      if ($docs.Count -gt 1) { $t = @($docs | Where-Object { $q[1].StartsWith($_.LocationName) }); if ($t.Count) { $docs = $t } }
    }
    foreach ($w in $docs) { foreach ($i in $w.Document.SelectedItems()) { $out += $i.Path }; if ($out.Count) { break } }
  } catch { }
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject @($out) -Compress)); [Console]::Out.Flush()
}
