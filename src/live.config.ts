/**
 * EmDash live content collection.
 *
 * Every EmDash content type (here, just `posts`) comes through this one
 * collection. Query it with getEmDashCollection() and getEmDashEntry().
 */

import { defineLiveCollection } from 'astro:content';
import { emdashLoader } from 'emdash/runtime';

export const collections = {
	_emdash: defineLiveCollection({ loader: emdashLoader() }),
};
