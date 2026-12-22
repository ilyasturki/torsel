import { area } from './runtime.ts';

const en = {
	providers: { places: 'Places', foods: 'Foods', books: 'Books', films: 'Films' },
	perHundred: (kcal: string) => `${kcal} kcal / 100 g`,
	badRequest: 'Bad request',
	/** What each source's licence asks to be shown with its suggestions. */
	credits: {
		openStreetMap: '© OpenStreetMap contributors',
		ciqual: 'Anses, table Ciqual 2025 (CC BY 4.0)',
		openFoodFacts: 'Open Food Facts (ODbL)',
		openLibrary: 'Open Library',
		wikidata: 'Wikidata (CC0)'
	},
	/** Keyed by OpenStreetMap's `cuisine` values. */
	cuisines: {
		african: 'African',
		american: 'American',
		argentinian: 'Argentinian',
		asian: 'Asian',
		brazilian: 'Brazilian',
		breton: 'Breton',
		british: 'British',
		burger: 'Burger',
		caribbean: 'Caribbean',
		chinese: 'Chinese',
		coffee_shop: 'Coffee shop',
		crepe: 'Crêpes',
		ethiopian: 'Ethiopian',
		french: 'French',
		german: 'German',
		greek: 'Greek',
		ice_cream: 'Ice cream',
		indian: 'Indian',
		italian: 'Italian',
		japanese: 'Japanese',
		kebab: 'Kebab',
		korean: 'Korean',
		lebanese: 'Lebanese',
		mediterranean: 'Mediterranean',
		mexican: 'Mexican',
		moroccan: 'Moroccan',
		peruvian: 'Peruvian',
		pizza: 'Pizza',
		portuguese: 'Portuguese',
		regional: 'Regional',
		russian: 'Russian',
		seafood: 'Seafood',
		spanish: 'Spanish',
		steak_house: 'Steakhouse',
		sushi: 'Sushi',
		tapas: 'Tapas',
		thai: 'Thai',
		turkish: 'Turkish',
		vegan: 'Vegan',
		vegetarian: 'Vegetarian',
		vietnamese: 'Vietnamese'
	}
};

const fr: typeof en = {
	providers: { places: 'Lieux', foods: 'Aliments', books: 'Livres', films: 'Films' },
	perHundred: (kcal) => `${kcal} kcal / 100 g`,
	badRequest: 'Requête invalide',
	credits: {
		openStreetMap: '© les contributeurs d’OpenStreetMap',
		ciqual: 'Anses, table Ciqual 2025 (CC BY 4.0)',
		openFoodFacts: 'Open Food Facts (ODbL)',
		openLibrary: 'Open Library',
		wikidata: 'Wikidata (CC0)'
	},
	cuisines: {
		african: 'Africaine',
		american: 'Américaine',
		argentinian: 'Argentine',
		asian: 'Asiatique',
		brazilian: 'Brésilienne',
		breton: 'Bretonne',
		british: 'Britannique',
		burger: 'Burger',
		caribbean: 'Antillaise',
		chinese: 'Chinoise',
		coffee_shop: 'Café',
		crepe: 'Crêpes',
		ethiopian: 'Éthiopienne',
		french: 'Française',
		german: 'Allemande',
		greek: 'Grecque',
		ice_cream: 'Glaces',
		indian: 'Indienne',
		italian: 'Italienne',
		japanese: 'Japonaise',
		kebab: 'Kebab',
		korean: 'Coréenne',
		lebanese: 'Libanaise',
		mediterranean: 'Méditerranéenne',
		mexican: 'Mexicaine',
		moroccan: 'Marocaine',
		peruvian: 'Péruvienne',
		pizza: 'Pizza',
		portuguese: 'Portugaise',
		regional: 'Régionale',
		russian: 'Russe',
		seafood: 'Fruits de mer',
		spanish: 'Espagnole',
		steak_house: 'Grill',
		sushi: 'Sushi',
		tapas: 'Tapas',
		thai: 'Thaïlandaise',
		turkish: 'Turque',
		vegan: 'Végane',
		vegetarian: 'Végétarienne',
		vietnamese: 'Vietnamienne'
	}
};

export default { en, fr };

export const lookup = area({ en, fr });
