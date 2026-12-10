from pathlib import Path
from urllib.request import urlretrieve
import sys

MODEL_URL = (
    "https://huggingface.co/harpreetsahota/"
    "car-dd-segmentation-yolov11/resolve/main/best.pt"
)
MODEL_DIR = Path(__file__).resolve().parent
MODEL_PATH = MODEL_DIR / "yolov11-seg-cardd.pt"

def reporthook(block_num, block_size, total_size):
    downloaded = block_num * block_size
    if total_size > 0:
        percent = min(downloaded * 100 / total_size, 100)
        print(f"\rDownloading: {percent:5.1f}%", end="", flush=True)

def main():
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    if MODEL_PATH.exists() and MODEL_PATH.stat().st_size > 1_000_000:
        print(f"Model already exists: {MODEL_PATH}")
        return
    print(f"Downloading CarDD YOLOv11-seg weights to:\n{MODEL_PATH}")
    try:
        urlretrieve(MODEL_URL, MODEL_PATH, reporthook)
        print("\nDownload complete.")
        print(f"File size: {MODEL_PATH.stat().st_size / 1024**2:.1f} MB")
    except Exception:
        MODEL_PATH.unlink(missing_ok=True)
        raise

if __name__ == "__main__":
    main()
