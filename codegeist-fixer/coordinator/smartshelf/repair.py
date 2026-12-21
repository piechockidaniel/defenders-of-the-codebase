"""Reviewed edits to the pinned SmartShelf example. Refuse an unexpected layout."""
from pathlib import Path
import xml.etree.ElementTree as ET

solution = Path("SmartShelfAI.slnx")
root = ET.parse(solution).getroot()
folders = {item.attrib["Name"]: item for item in root.findall("Folder")}
compose = folders["/docker/"].find("Project[@Path='docker-compose.dcproj']/Build")
if compose is None or compose.get("Type") == "false":
    raise SystemExit("Unexpected Compose project configuration")
# Keep Visual Studio's explicit Compose launch. Regular builds must exercise
# every managed project, including the test suites, without a Docker daemon.
compose.set("Type", "false")
for name in ("src", "tests"):
    folder = folders[f"/{name}/"]
    existing = {p.attrib["Path"] for p in folder.findall("Project")}
    for path in sorted(Path(name).glob("*/*.csproj")):
        if path.as_posix() not in existing:
            ET.SubElement(folder, "Project", Path=path.as_posix())
ET.indent(root)
solution.write_text(ET.tostring(root, encoding="unicode") + "\n", encoding="utf-8")

readme = Path("README.md")
text = readme.read_text(encoding="utf-8")
heading = "## Containers with Docker or Podman"
if text.count(heading) != 1 or "scripts/compose.ps1" in text:
    raise SystemExit("Unexpected SmartShelf README")
usage = """
For PowerShell 7, use the repository launcher when the Docker CLI has no
Compose plugin. It checks Docker Compose, standalone docker-compose, then
Podman Compose. The config check needs no daemon. Starting services does.

~~~powershell
pwsh -NoProfile -File ./scripts/compose.ps1 config --services
pwsh -NoProfile -File ./scripts/compose.ps1 up --build -d
pwsh -NoProfile -File ./scripts/compose.ps1 down
~~~

The default .NET solution build includes the API and both test projects.
The Visual Studio Compose project is available for explicit launches.
"""
readme.write_text(text.replace(heading, heading + "\n" + usage.rstrip()), encoding="utf-8")
