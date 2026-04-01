#!/usr/bin/env python3
"""
Generate Minecraft-style enemy sprites for Bot Battle Royale
"""
from PIL import Image, ImageDraw
import os

# Create assets/textures directory if it doesn't exist
os.makedirs('assets/textures', exist_ok=True)

# Create Skeleton sprite (32x32)
print("Creating skeleton.png...")
skeleton = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
draw = ImageDraw.Draw(skeleton)

# Skeleton body (white/gray bones)
# Head
draw.rectangle([10, 4, 22, 12], fill=(220, 220, 220, 255))
draw.rectangle([12, 6, 14, 10], fill=(30, 30, 30, 255))  # Left eye
draw.rectangle([18, 6, 20, 10], fill=(30, 30, 30, 255))  # Right eye

# Body
draw.rectangle([11, 12, 21, 22], fill=(200, 200, 200, 255))

# Arms
draw.rectangle([7, 13, 10, 21], fill=(220, 220, 220, 255))  # Left arm
draw.rectangle([22, 13, 25, 21], fill=(220, 220, 220, 255))  # Right arm

# Legs
draw.rectangle([12, 22, 15, 30], fill=(220, 220, 220, 255))  # Left leg
draw.rectangle([17, 22, 20, 30], fill=(220, 220, 220, 255))  # Right leg

skeleton.save('assets/textures/skeleton.png')
print("✓ Created skeleton.png")

# Create Arrow sprite (16x16, smaller projectile)
print("Creating arrow.png...")
arrow = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
draw = ImageDraw.Draw(arrow)

# Arrow shaft (brown)
draw.rectangle([2, 7, 12, 9], fill=(139, 90, 43, 255))
# Arrow head (gray/silver)
draw.polygon([12, 5, 15, 8, 12, 11], fill=(150, 150, 150, 255))
# Fletching (red/white)
draw.polygon([2, 6, 5, 7, 2, 10], fill=(200, 50, 50, 255))

arrow.save('assets/textures/arrow.png')
print("✓ Created arrow.png")

# Create Spider sprite (32x32 - wider)
print("Creating spider.png...")
spider = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
draw = ImageDraw.Draw(spider)

# Spider body (dark brown/black)
# Main body
draw.ellipse([8, 10, 24, 22], fill=(40, 25, 15, 255))
# Head
draw.ellipse([10, 6, 22, 14], fill=(30, 20, 10, 255))

# Eyes (red)
draw.rectangle([12, 8, 14, 10], fill=(200, 0, 0, 255))  # Left front
draw.rectangle([18, 8, 20, 10], fill=(200, 0, 0, 255))  # Right front
draw.rectangle([14, 7, 15, 9], fill=(150, 0, 0, 255))   # Left mid
draw.rectangle([17, 7, 18, 9], fill=(150, 0, 0, 255))   # Right mid

# Legs (8 legs)
# Left side
draw.line([8, 12, 2, 8], fill=(30, 20, 10, 255), width=2)
draw.line([8, 16, 2, 14], fill=(30, 20, 10, 255), width=2)
draw.line([8, 20, 4, 24], fill=(30, 20, 10, 255), width=2)
draw.line([10, 22, 6, 28], fill=(30, 20, 10, 255), width=2)

# Right side
draw.line([24, 12, 30, 8], fill=(30, 20, 10, 255), width=2)
draw.line([24, 16, 30, 14], fill=(30, 20, 10, 255), width=2)
draw.line([24, 20, 28, 24], fill=(30, 20, 10, 255), width=2)
draw.line([22, 22, 26, 28], fill=(30, 20, 10, 255), width=2)

spider.save('assets/textures/spider.png')
print("✓ Created spider.png")

# Create Poisonous Spider variant (green tint)
print("Creating spider_poison.png...")
spider_poison = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
draw = ImageDraw.Draw(spider_poison)

# Spider body with green tint
draw.ellipse([8, 10, 24, 22], fill=(30, 60, 25, 255))
draw.ellipse([10, 6, 22, 14], fill=(25, 50, 20, 255))

# Eyes (green glow)
draw.rectangle([12, 8, 14, 10], fill=(100, 255, 50, 255))
draw.rectangle([18, 8, 20, 10], fill=(100, 255, 50, 255))
draw.rectangle([14, 7, 15, 9], fill=(50, 200, 25, 255))
draw.rectangle([17, 7, 18, 9], fill=(50, 200, 25, 255))

# Legs (green tinted)
draw.line([8, 12, 2, 8], fill=(25, 50, 20, 255), width=2)
draw.line([8, 16, 2, 14], fill=(25, 50, 20, 255), width=2)
draw.line([8, 20, 4, 24], fill=(25, 50, 20, 255), width=2)
draw.line([10, 22, 6, 28], fill=(25, 50, 20, 255), width=2)
draw.line([24, 12, 30, 8], fill=(25, 50, 20, 255), width=2)
draw.line([24, 16, 30, 14], fill=(25, 50, 20, 255), width=2)
draw.line([24, 20, 28, 24], fill=(25, 50, 20, 255), width=2)
draw.line([22, 22, 26, 28], fill=(25, 50, 20, 255), width=2)

spider_poison.save('assets/textures/spider_poison.png')
print("✓ Created spider_poison.png")

# Create poison particle effect (8x8 small particle)
print("Creating poison_particle.png...")
poison_particle = Image.new('RGBA', (8, 8), (0, 0, 0, 0))
draw = ImageDraw.Draw(poison_particle)
draw.ellipse([1, 1, 7, 7], fill=(100, 255, 50, 200))  # Semi-transparent green
poison_particle.save('assets/textures/poison_particle.png')
print("✓ Created poison_particle.png")

print("\n✅ All enemy sprites created successfully in assets/textures/")
print("   - skeleton.png (32x32)")
print("   - arrow.png (16x16)")
print("   - spider.png (32x32)")
print("   - spider_poison.png (32x32)")
print("   - poison_particle.png (8x8)")
