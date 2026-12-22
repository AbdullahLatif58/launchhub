import {
  SIDEPROJECTORS_LISTING_PURPOSES,
  SIDEPROJECTORS_PROJECT_TYPES,
  TRYLAUNCH_LAUNCH_TYPES,
} from '../platform-product-fields/index.mjs';

const options = values => values.map(value => ({ label: value, value }));

// Canonical product fields are shared by the product form, recorder mapper,
// validation pipeline and saved PostgreSQL Product.details JSONB payload.
// Reusable platform fields live here; per-submission choices still use
// platform overrides when a product has no saved value.
export const CANONICAL_PRODUCT_FIELD_REGISTRY = [
  { key: 'name', label: 'Product Name', component: 'text', section: 'Core Identity', required: true, placeholder: 'LaunchHub', aliases: ['name','appname','productname','toolname','startupname','producttitle','apptitle','tooltitle','title'] },
  { key: 'website', label: 'Website URL', component: 'url', section: 'Core Identity', required: true, placeholder: 'https://example.com', aliases: ['website','websiteurl','url','toolurl','customwebsite','homepage','homepageurl','producturl','productwebsite','webaddress'] },
  { key: 'tagline', label: 'Tagline', component: 'text', section: 'Core Identity', placeholder: 'One-line value proposition', aliases: ['tagline','slogan','oneliner','valueproposition'] },
  { key: 'shortDescription', label: 'Short Description', component: 'textarea', section: 'Core Identity', maxLength: 300, aliases: ['shortdescription','summary','productsummary'] },
  { key: 'longDescription', label: 'Long Description', component: 'textarea', section: 'Core Identity', minLength: 20, maxLength: 2500, aliases: ['longdescription'] },
  { key: 'email', label: 'Contact Email', component: 'email', section: 'Core Identity', placeholder: 'contact@example.com', aliases: ['youremail','contactemail','email'] },
  { key: 'category', label: 'Categories', component: 'category', section: 'Classification & Tags', multiple: true, aliases: ['category','categories','categorylist','primarycategory'] },
  { key: 'tags', label: 'Tags', component: 'tags', section: 'Classification & Tags', aliases: ['tags','keywords'] },
  { key: 'platformTypes', label: 'Platform Types', component: 'platform_type', section: 'Classification & Tags', aliases: ['platformtypes','platforms','supportedplatforms'] },
  { key: 'markets', label: 'Markets', component: 'multiselect', section: 'Classification & Tags', multiple: true, maxItems: 5, allowCustom: true, searchable: true, placeholder: 'Search or add a market…', help: 'Add up to five market labels supported by the platform.', aliases: ['markets','market'] },
  { key: 'pricingModel', label: 'Pricing Model', component: 'text', section: 'Pricing & Audience', placeholder: 'Free / Freemium / Paid', aliases: ['pricingmodel','pricing'] },
  { key: 'price', label: 'Price', component: 'text', section: 'Pricing & Audience', placeholder: '$19/mo', aliases: ['startingpriceusdmonth','price','monthlyprice'] },
  { key: 'freePlan', label: 'Has free plan', component: 'checkbox', section: 'Pricing & Audience', aliases: ['hasfreeplan'] },
  { key: 'freeTrial', label: 'Has free trial', component: 'checkbox', section: 'Pricing & Audience', aliases: ['hasfreetrial'] },
  { key: 'targetUsers', label: 'Target Users', component: 'text', section: 'Pricing & Audience', placeholder: 'Founders, Indie Hackers, Product Teams', aliases: ['targetusers','targetaudience','audience'] },
  { key: 'languages', label: 'Languages', component: 'language', section: 'Technology', aliases: ['languages','programminglanguages'] },
  { key: 'techStack', label: 'Technology stack', component: 'technology', section: 'Technology', aliases: ['techstack','technologystack','technology','buildstack','frameworks','libraries','databases','hosting','services','stack'] },
  { key: 'features', label: 'Features', component: 'repeater', section: 'Features & Use Cases', placeholder: 'Add key feature (F2)...', aliases: ['keyfeatures','features'] },
  { key: 'benefits', label: 'Benefits', component: 'repeater', section: 'Features & Use Cases', placeholder: 'Add a distinct customer benefit...', aliases: ['benefits'] },
  { key: 'useCases', label: 'Use Cases', component: 'repeater', section: 'Features & Use Cases', placeholder: 'Add use case (F2)...', aliases: ['usecases'] },
  { key: 'logo', label: 'Logo', component: 'file', section: 'Media & Social Links', help: 'Upload the product logo once for reuse.', aliases: ['logo','icon','iconimage','productlogo'] },
  { key: 'cover', label: 'Cover Image', component: 'file', section: 'Media & Social Links', aliases: ['cover','coverimage','productcover'] },
  { key: 'screenshots', label: 'Screenshots', component: 'file', section: 'Media & Social Links', multiple: true, help: 'Upload up to 20 screenshots.', aliases: ['screenshot','screenshots','galleryimages','images'] },
  { key: 'demoVideo', label: 'Product video URL', component: 'url', section: 'Media & Social Links', placeholder: 'https://youtube.com/watch?v=...', aliases: ['demovideo','demourl','videourl','video'] },
  { key: 'twitter', label: 'X / Twitter URL', component: 'url', section: 'Media & Social Links', placeholder: 'https://x.com/...', aliases: ['twitter','twitterurl','xurl'] },
  { key: 'socialLinkedIn', label: 'LinkedIn URL', component: 'url', section: 'Media & Social Links', placeholder: 'https://linkedin.com/company/...', help: 'Also fills AlternativeTo’s recorded LinkedIn social link.', aliases: ['linkedin','linkedinurl','linkedinprofile','sociallinkedin'] },
  { key: 'facebook', label: 'Facebook URL', component: 'url', section: 'Media & Social Links', aliases: ['facebook','facebookurl'] },
  { key: 'instagram', label: 'Instagram URL', component: 'url', section: 'Media & Social Links', aliases: ['instagram','instagramurl'] },
  { key: 'youtube', label: 'YouTube URL', component: 'url', section: 'Media & Social Links', aliases: ['youtube','youtubeurl'] },
  { key: 'github', label: 'GitHub URL', component: 'url', section: 'Media & Social Links', placeholder: 'https://github.com/...', aliases: ['github','githuburl'] },
  { key: 'launchType', label: 'Launch Type', component: 'select', section: 'Platform-Specific Details', options: options(TRYLAUNCH_LAUNCH_TYPES), aliases: ['launchtype','submissiontype'] },
  { key: 'listingPurpose', label: 'Listing Purpose', component: 'select', section: 'Platform-Specific Details', options: options(SIDEPROJECTORS_LISTING_PURPOSES), aliases: ['listingpurpose','projectpurpose'] },
  { key: 'projectType', label: 'Project Type', component: 'select', section: 'Platform-Specific Details', options: options(SIDEPROJECTORS_PROJECT_TYPES), aliases: ['projecttype'] },
  { key: 'makerHandle', label: 'Maker Handle', component: 'text', section: 'Platform-Specific Details', help: 'Optional. Used when TinyLaunch asks for a maker profile handle.', aliases: ['makerhandle','handle'] },
  { key: 'metaTitle', label: 'SEO Meta Title', component: 'text', section: 'SEO Information', aliases: ['metatitle','seotitle'] },
  { key: 'metaDescription', label: 'SEO Meta Description', component: 'textarea', section: 'SEO Information', maxLength: 160, aliases: ['metadescription','seodescription'] },
];

export const CANONICAL_PRODUCT_FORM_FIELDS = CANONICAL_PRODUCT_FIELD_REGISTRY;
export const CANONICAL_PRODUCT_ALIASES = Object.fromEntries(
  CANONICAL_PRODUCT_FIELD_REGISTRY.flatMap(field => field.aliases.map(alias => [alias, field.key])),
);

// Preserve historic key spellings while keeping the values canonical.
export const CANONICAL_PRODUCT_KEY_ALIASES = {
  producturl: 'website', productwebsite: 'website', customwebsite: 'website', homepage: 'website', homepageurl: 'website', toolurl: 'website', websiteurl: 'website',
  categories: 'category', categorylist: 'category', primarycategory: 'category',
  targetaudience: 'targetUsers', audience: 'targetUsers',
  keyfeatures: 'features', videos: 'demoVideo', videoUrl: 'demoVideo',
  sociallinks: 'socialLinks',
};

