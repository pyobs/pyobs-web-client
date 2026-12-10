# Test data for the local portal: run through `manage.py shell` by run-portal.sh, safe to run again.
# Users match the Keycloak users of realm.json by email, so their first login links to these.
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from pyobs_portal.api.models import Project, Task

User = get_user_model()
users = {}
for name in ("admin", "member", "nobody"):
    users[name], _ = User.objects.get_or_create(username=name, defaults={"email": f"{name}@local.test"})

# The administrator of the portal is a superuser here, as `portal-admin` makes it in Keycloak.
User.objects.filter(username="admin").update(is_superuser=True, is_staff=True)
users["admin"].refresh_from_db()

# galaxies: the member may write. open: public, so everybody reads and nobody but members writes.
galaxies, _ = Project.objects.get_or_create(code="galaxies", defaults={"name": "Galaxies", "public": False})
openp, _ = Project.objects.get_or_create(code="open", defaults={"name": "Open", "public": True})
galaxies.users.add(users["member"])
openp.users.add(users["nobody"])

target = lambda name, ra, dec: {
    "class": "pyobs.robotic.scheduler.targets.SiderealTarget", "name": name, "ra": ra, "dec": dec}
body = lambda code, name, project, active=True: {
    "id": code, "name": name, "project": project, "duration": 1800, "priority": 5.5, "active": active,
    "script": {"class": "pyobs.robotic.scripts.LcoDefaultScript"},
    "constraints": [{"class": "pyobs.robotic.scheduler.constraints.AirmassConstraint", "max_airmass": 2}],
    "merits": [{"class": "pyobs.robotic.scheduler.merits.PerNightMerit", "count": 1}],
    "target": target(name, 10.68, 41.27)}

client = APIClient(HTTP_HOST="localhost")
client.force_authenticate(users["admin"])
for code, name, project, active in (
    ("M31", "Andromeda", "galaxies", True),
    ("M33", "Triangulum", "galaxies", False),
    ("M81", "Bode's Galaxy", "open", True),
):
    if not Task.objects.filter(code=code).exists():
        res = client.post(f"/api/projects/{project}/tasks/", body(code, name, project, active), format="json")
        assert res.status_code == 201, (code, res.status_code, res.content)
print("seeded:", Project.objects.count(), "projects,", Task.objects.count(), "tasks")
