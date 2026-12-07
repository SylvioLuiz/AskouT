-- O tipo do Google "night_club" aparecia cru em Locais (gestão): passa a ser "Balada".
UPDATE "Venue" SET "category" = 'Balada' WHERE lower(trim("category")) IN ('night_club', 'night club', 'night-club', 'nightclub');
