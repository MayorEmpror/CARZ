
from huggingface_hub import HfApi, snapshot_download

repo = "DamianBoborzi/MeshFleet"

api = HfApi()

# Find actual GLB files in the meshes directory
files = api.list_repo_files(
    repo_id=repo,
    repo_type="dataset"
)

models = sorted(
    f for f in files
    if f.startswith("meshes/") and f.endswith(".glb")
)

print(f"Available GLB models: {len(models)}")

# Select exactly 100
selected = models[:100]

print(f"Downloading {len(selected)} models...")

snapshot_download(
    repo_id=repo,
    repo_type="dataset",
    allow_patterns=selected,
    local_dir="./MeshFleet_100"
)

print("Download complete!")
