import base64
from io import BytesIO
from PIL import Image, ImageOps

DUPLICATE_HASH_THRESHOLD = 8


def compute_dhash_from_bytes(raw: bytes) -> str:
    with Image.open(BytesIO(raw)) as img:
        transposed = ImageOps.exif_transpose(img)
        if transposed.mode in ("RGBA", "LA") or (
            transposed.mode == "P" and "transparency" in transposed.info
        ):
            rgba = transposed.convert("RGBA")
            bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
            gray_src = Image.alpha_composite(bg, rgba).convert("L")
        else:
            gray_src = transposed.convert("L")
        gray = gray_src.resize((9, 8), Image.Resampling.BILINEAR)
        pixels = list(gray.getdata())
    bits = []
    for row in range(8):
        for col in range(8):
            left = pixels[row * 9 + col]
            right = pixels[row * 9 + col + 1]
            bits.append("1" if left > right else "0")
    bit_str = "".join(bits)
    return "".join(f"{int(bit_str[i : i + 4], 2):x}" for i in range(0, 64, 4))


def compute_dhash_from_data_url(data_url: str) -> str:
    if "," not in data_url:
        raise ValueError("Invalid image data URL")
    b64 = data_url.split(",", 1)[1].strip()
    raw = base64.b64decode(b64)
    return compute_dhash_from_bytes(raw)


def hamming_distance(hex_a: str, hex_b: str) -> int:
    if not hex_a or not hex_b or len(hex_a) != len(hex_b):
        return 64
    try:
        return (int(hex_a, 16) ^ int(hex_b, 16)).bit_count()
    except ValueError:
        return 64
