using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyProduct("mustplay")]
[assembly: AssemblyVersion("0.13.0.0")]
[assembly: AssemblyFileVersion("0.13.0.0")]
[assembly: AssemblyInformationalVersion("0.13.0")]

static class Setup {
    const string Name = "mustplay 0.13.0";
    const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\mustplay-0.13.0";
    static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Programs", "mustplay", Name);
    static readonly string Player = Path.Combine(Root, "mustplay.exe");
    static readonly string Remover = Path.Combine(Root, "Uninstall.exe");
    static readonly string Menu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk");
    static readonly string Desktop = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Name + ".lnk");

    [STAThread]
    static int Main(string[] args) {
        bool quiet = Array.IndexOf(args, "--silent") >= 0;
        try {
#if UNINSTALL
            if (!quiet && MessageBox.Show("Удалить " + Name + "? Музыка и настройки сохранятся.",
                Name, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
            if (Application.ExecutablePath.Equals(Remover, StringComparison.OrdinalIgnoreCase)) {
                string copy = Path.Combine(Path.GetTempPath(), "mustplay-remove-" + Guid.NewGuid().ToString("N") + ".exe");
                File.Copy(Remover, copy);
                Process.Start(copy, "--silent");
                return 0;
            }
            Remove();
#else
            bool desktop = Array.IndexOf(args, "--desktop") >= 0;
            if (!quiet) {
                using (var form = new Form { Text = "Установка " + Name, Width = 430, Height = 190,
                    FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false,
                    StartPosition = FormStartPosition.CenterScreen }) {
                    var option = new CheckBox { Text = "Создать ярлык на рабочем столе", AutoSize = true, Left = 18, Top = 55 };
                    var install = new Button { Text = "Установить", Left = 175, Top = 100, Width = 110, DialogResult = DialogResult.OK };
                    var cancel = new Button { Text = "Отмена", Left = 295, Top = 100, Width = 95, DialogResult = DialogResult.Cancel };
                    form.Controls.AddRange(new Control[] { new Label { Text = Name + " для текущего пользователя", AutoSize = true, Left = 18, Top = 18 }, option, install, cancel });
                    form.AcceptButton = install;
                    form.CancelButton = cancel;
                    if (form.ShowDialog() != DialogResult.OK) return 0;
                    desktop = option.Checked;
                }
            }
            Install(desktop);
            if (!quiet) MessageBox.Show("Откройте " + Name + " через меню «Пуск».", "Установка завершена");
#endif
            return 0;
        } catch (Exception error) {
            if (!quiet) MessageBox.Show(error.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

#if UNINSTALL
    static void Remove() {
        using (var entry = Registry.CurrentUser.OpenSubKey(Key)) {
            if (entry == null || (string)entry.GetValue("InstallLocation") != Root) return;
        }
        if ((File.GetAttributes(Root) & FileAttributes.ReparsePoint) != 0) throw new IOException("Недопустимая папка установки.");
        using (var files = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("files"))) {
            string relative;
            while ((relative = files.ReadLine()) != null) {
                string file = Path.GetFullPath(Path.Combine(Root, relative));
                if (!file.StartsWith(Root + "\\", StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
                var folder = new DirectoryInfo(Path.GetDirectoryName(file));
                while (folder.FullName != Root) {
                    if (folder.Exists && (folder.Attributes & FileAttributes.ReparsePoint) != 0) throw new IOException("Папка приложения перенаправлена.");
                    folder = folder.Parent;
                }
                File.Delete(file);
                folder = new DirectoryInfo(Path.GetDirectoryName(file));
                while (folder.FullName != Root && folder.Exists && folder.GetFileSystemInfos().Length == 0) {
                    folder.Delete();
                    folder = folder.Parent;
                }
            }
        }
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        foreach (var link in new[] { Menu, Desktop }) {
            if (File.Exists(link) && String.Equals(shell.CreateShortcut(link).TargetPath, Player, StringComparison.OrdinalIgnoreCase))
                File.Delete(link);
        }
        for (int attempt = 0; ; attempt++) {
            try { File.Delete(Remover); break; }
            catch (IOException) { if (attempt >= 50) throw; System.Threading.Thread.Sleep(100); }
        }
        if (Directory.GetFileSystemEntries(Root).Length == 0) Directory.Delete(Root);
        Registry.CurrentUser.DeleteSubKey(Key, false);
    }
#else
    static void Install(bool desktop) {
        if (Directory.Exists(Root) || File.Exists(Menu) || (desktop && File.Exists(Desktop)))
            throw new IOException("Папка или ярлык " + Name + " уже существует. Проверьте предыдущую установку.");
        using (var existing = Registry.CurrentUser.OpenSubKey(Key))
            if (existing != null) throw new IOException("Эта версия уже установлена.");
        var staging = Root + "-" + Guid.NewGuid().ToString("N");
        Directory.CreateDirectory(staging);
        bool moved = false;
        try {
            var assembly = Assembly.GetExecutingAssembly();
            using (var payload = assembly.GetManifestResourceStream("mustplay.zip"))
            using (var zip = new ZipArchive(payload, ZipArchiveMode.Read)) zip.ExtractToDirectory(staging);
            string extracted = Path.Combine(staging, Name);
            if (!File.Exists(Path.Combine(extracted, "mustplay.exe"))) throw new InvalidDataException();
            using (var binary = assembly.GetManifestResourceStream("uninstaller"))
            using (var output = File.Create(Path.Combine(extracted, "Uninstall.exe"))) binary.CopyTo(output);
            Directory.Move(extracted, Root);
            moved = true;
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            foreach (string link in desktop ? new[] { Menu, Desktop } : new[] { Menu }) {
                Directory.CreateDirectory(Path.GetDirectoryName(link));
                dynamic shortcut = shell.CreateShortcut(link);
                shortcut.TargetPath = Player;
                shortcut.WorkingDirectory = Root;
                shortcut.Save();
            }
            using (var entry = Registry.CurrentUser.CreateSubKey(Key)) {
                entry.SetValue("DisplayName", Name);
                entry.SetValue("DisplayVersion", "0.13.0");
                entry.SetValue("DisplayIcon", Player);
                entry.SetValue("InstallLocation", Root);
                entry.SetValue("UninstallString", "\"" + Remover + "\"");
                entry.SetValue("QuietUninstallString", "\"" + Remover + "\" --silent");
                entry.SetValue("NoModify", 1);
                entry.SetValue("NoRepair", 1);
            }
        } catch {
            if (moved) {
                File.Delete(Menu);
                if (desktop) File.Delete(Desktop);
                Registry.CurrentUser.DeleteSubKey(Key, false);
                Directory.Move(Root, Path.Combine(staging, Name));
            }
            throw;
        } finally {
            Directory.Delete(staging, true);
        }
    }
#endif
}
