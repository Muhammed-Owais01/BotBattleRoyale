#!/usr/bin/env python3
"""
Create a logo for the IEEE & ACM Bot Battle Royale Competition
"""
import pygame
import math

def create_logo():
    """Create an attractive logo for the IEEE & ACM Bot Battle Royale competition"""
    # Logo dimensions
    width, height = 800, 600
    
    # Initialize pygame
    pygame.init()
    surface = pygame.Surface((width, height))
    
    # Background - dark tech theme with gradient effect
    for y in range(height):
        alpha = y / height
        color = (
            int(10 + alpha * 20),
            int(10 + alpha * 30),
            int(30 + alpha * 50)
        )
        pygame.draw.line(surface, color, (0, y), (width, y))
    
    # Draw circuit board pattern in background (subtle)
    circuit_color = (40, 60, 80)
    for i in range(0, width, 100):
        pygame.draw.line(surface, circuit_color, (i, 0), (i, height), 1)
    for i in range(0, height, 100):
        pygame.draw.line(surface, circuit_color, (0, i), (width, i), 1)
    
    # Draw connecting nodes
    for i in range(0, width, 100):
        for j in range(0, height, 100):
            pygame.draw.circle(surface, circuit_color, (i, j), 3)
    
    # Main title background panel
    title_panel_rect = pygame.Rect(50, 100, width - 100, 140)
    panel_surface = pygame.Surface((title_panel_rect.width, title_panel_rect.height), pygame.SRCALPHA)
    pygame.draw.rect(panel_surface, (20, 30, 50, 200), panel_surface.get_rect(), border_radius=15)
    pygame.draw.rect(panel_surface, (100, 150, 255, 150), panel_surface.get_rect(), 3, border_radius=15)
    surface.blit(panel_surface, title_panel_rect.topleft)
    
    # Main Title - BOT BATTLE ROYALE
    font_large = pygame.font.SysFont("Arial", 72, bold=True)
    font_medium = pygame.font.SysFont("Arial", 36, bold=True)
    font_small = pygame.font.SysFont("Arial", 28, bold=False)
    
    # Title with glow effect
    title_text = "BOT BATTLE ROYALE"
    colors = [(255, 215, 0), (255, 200, 0), (255, 180, 0)]  # Gold gradient
    
    for i, color in enumerate(colors):
        title_surf = font_large.render(title_text, True, color)
        title_rect = title_surf.get_rect(center=(width // 2, 150 - i))
        surface.blit(title_surf, title_rect)
    
    # Subtitle
    subtitle_text = "GRID RUNNERS CHAMPIONSHIP"
    subtitle_surf = font_medium.render(subtitle_text, True, (150, 200, 255))
    subtitle_rect = subtitle_surf.get_rect(center=(width // 2, 210))
    surface.blit(subtitle_surf, subtitle_rect)
    
    # IEEE & ACM Collaboration Section
    collab_y = 300
    
    # Draw IEEE logo representation (left side)
    ieee_x = 200
    ieee_panel = pygame.Surface((140, 140), pygame.SRCALPHA)
    pygame.draw.rect(ieee_panel, (0, 100, 200, 220), ieee_panel.get_rect(), border_radius=10)
    pygame.draw.rect(ieee_panel, (0, 150, 255), ieee_panel.get_rect(), 3, border_radius=10)
    surface.blit(ieee_panel, (ieee_x - 70, collab_y - 70))
    
    # IEEE Text
    ieee_font = pygame.font.SysFont("Arial", 48, bold=True)
    ieee_surf = ieee_font.render("IEEE", True, (255, 255, 255))
    ieee_rect = ieee_surf.get_rect(center=(ieee_x, collab_y))
    surface.blit(ieee_surf, ieee_rect)
    
    # Draw ACM logo representation (right side)
    acm_x = 600
    acm_panel = pygame.Surface((140, 140), pygame.SRCALPHA)
    pygame.draw.rect(acm_panel, (200, 0, 100, 220), acm_panel.get_rect(), border_radius=10)
    pygame.draw.rect(acm_panel, (255, 0, 150), acm_panel.get_rect(), 3, border_radius=10)
    surface.blit(acm_panel, (acm_x - 70, collab_y - 70))
    
    # ACM Text
    acm_font = pygame.font.SysFont("Arial", 48, bold=True)
    acm_surf = acm_font.render("ACM", True, (255, 255, 255))
    acm_rect = acm_surf.get_rect(center=(acm_x, collab_y))
    surface.blit(acm_surf, acm_rect)
    
    # Draw collaboration symbol (connection between IEEE and ACM)
    pygame.draw.line(surface, (255, 215, 0), (ieee_x + 70, collab_y), (acm_x - 70, collab_y), 4)
    
    # Draw bot icons at connection points
    for x in [ieee_x + 70, acm_x - 70]:
        # Bot icon
        bot_size = 25
        bot_rect = pygame.Rect(x - bot_size//2, collab_y - bot_size//2, bot_size, bot_size)
        pygame.draw.rect(surface, (255, 215, 0), bot_rect, border_radius=5)
        pygame.draw.rect(surface, (255, 255, 255), bot_rect, 2, border_radius=5)
    
    # Center collaboration text
    collab_font = pygame.font.SysFont("Arial", 32, bold=True)
    collab_surf = collab_font.render("×", True, (255, 215, 0))
    collab_rect = collab_surf.get_rect(center=(width // 2, collab_y))
    
    # Draw glow behind collaboration symbol
    glow_surf = pygame.Surface((60, 60), pygame.SRCALPHA)
    pygame.draw.circle(glow_surf, (255, 215, 0, 100), (30, 30), 30)
    surface.blit(glow_surf, (width // 2 - 30, collab_y - 30))
    surface.blit(collab_surf, collab_rect)
    
    # Powered by/Presented by text
    presented_text = "A Collaborative Competition"
    presented_surf = font_small.render(presented_text, True, (200, 200, 200))
    presented_rect = presented_surf.get_rect(center=(width // 2, collab_y + 90))
    surface.blit(presented_surf, presented_rect)
    
    # Bottom section - Game features
    features_y = 470
    features = [
        "🤖 Intelligent AI Bots",
        "⚡ Strategic Gameplay",
        "🎮 Real-time Battle Arena"
    ]
    
    feature_font = pygame.font.SysFont("Arial", 20, bold=False)
    x_offset = width // 4
    for i, feature in enumerate(features):
        feature_surf = feature_font.render(feature, True, (180, 220, 255))
        feature_rect = feature_surf.get_rect(center=(x_offset * (i + 0.75), features_y))
        surface.blit(feature_surf, feature_rect)
    
    # Add some animated-looking elements (static but look dynamic)
    # Corner decorations
    for corner in [(50, 50), (width - 50, 50), (50, height - 50), (width - 50, height - 50)]:
        pygame.draw.circle(surface, (100, 150, 255, 100), corner, 30, 2)
        pygame.draw.circle(surface, (100, 150, 255, 50), corner, 20, 2)
    
    # Save the logo
    pygame.image.save(surface, "/home/runner/work/BotBattleRoyale/BotBattleRoyale/assets/logo.png")
    print("✓ Logo created successfully: assets/logo.png")
    
    pygame.quit()

if __name__ == "__main__":
    create_logo()
