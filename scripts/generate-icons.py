#!/usr/bin/env python3
"""
Flow 应用图标生成器
生成 PWA 所需的 192x192 和 512x512 图标
"""

from PIL import Image, ImageDraw, ImageFont
import os
import sys

def create_icon(size, is_maskable=False, output_path=None):
    """创建一个 Flow 风格的图标"""

    # 创建画布
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # 计算边距
    if is_maskable:
        padding = int(size * 0.1)  # Maskable 图标边距较小
        corner_radius = 0
    else:
        padding = int(size * 0.1)
        corner_radius = int(size * 0.2)

    inner_size = size - (padding * 2)

    # 绘制渐变背景（用纯色近似）
    # 从 #667eea 到 #764ba2 的渐变
    for y in range(padding, size - padding):
        ratio = (y - padding) / inner_size
        r = int(102 + (118 - 102) * ratio)  # 0x66=102, 0x76=118
        g = int(126 + (75 - 126) * ratio)   # 0x7e=126, 0x4b=75
        b = int(234 + (162 - 234) * ratio)  # 0xea=234, 0xa2=162

        if corner_radius > 0:
            # 圆角矩形 - 只在边界内绘制
            draw.line([(padding, y), (size - padding, y)], fill=(r, g, b, 255))
        else:
            draw.line([(0, y), (size, y)], fill=(r, g, b, 255))

    # 如果是圆角图标，裁剪圆角
    if corner_radius > 0:
        # 创建圆角遮罩
        mask = Image.new('L', (size, size), 0)
        mask_draw = ImageDraw.Draw(mask)
        mask_draw.rounded_rectangle(
            [padding, padding, size - padding, size - padding],
            radius=corner_radius,
            fill=255
        )
        img.putalpha(mask)

    # 绘制 "F" 文字
    try:
        # 尝试使用系统字体
        font_size = int(size * (0.35 if is_maskable else 0.45))
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", font_size)
    except:
        try:
            font = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", font_size)
        except:
            font = ImageFont.load_default()

    # 获取文字尺寸
    text = "F"
    bbox = draw.textbbox((0, 0), text, font=font)
    text_width = bbox[2] - bbox[0]
    text_height = bbox[3] - bbox[1]

    # 计算文字位置（居中）
    text_x = (size - text_width) / 2 - bbox[0]
    text_y = (size - text_height) / 2 - bbox[1]

    # 绘制文字
    draw.text((text_x, text_y), text, font=font, fill=(255, 255, 255, 255))

    # 保存
    if output_path:
        img.save(output_path, 'PNG')
        print(f"Created: {output_path}")

    return img

def main():
    # 图标输出目录
    icons_dir = os.path.join(os.path.dirname(__file__), '..', 'apps', 'reader', 'public', 'icons')

    if not os.path.exists(icons_dir):
        print(f"Error: Directory not found: {icons_dir}")
        sys.exit(1)

    print("Generating Flow PWA icons...")
    print(f"Output directory: {icons_dir}")
    print()

    # 生成标准图标
    create_icon(192, is_maskable=False, output_path=os.path.join(icons_dir, '192.png'))
    create_icon(512, is_maskable=False, output_path=os.path.join(icons_dir, '512.png'))

    # 生成 maskable 图标
    create_icon(192, is_maskable=True, output_path=os.path.join(icons_dir, 'maskable-192.png'))
    create_icon(512, is_maskable=True, output_path=os.path.join(icons_dir, 'maskable-512.png'))

    print()
    print("All icons generated successfully!")
    print("Please refresh your browser (Ctrl+F5) to see the new icons.")

if __name__ == "__main__":
    main()
