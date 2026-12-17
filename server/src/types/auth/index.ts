export type CampaignAuthPreference='already_logged_in'|'login_first'|'signup_first'|'auto_detect';
export interface CampaignAuthentication {googleEmail:string;preference:CampaignAuthPreference;overrides?:Record<string,CampaignAuthPreference>}
export interface Signin {mode?:'session'|'login'|'signup'|'auto';authPreference?:CampaignAuthPreference;alreadyLoggedIn:boolean;method:'existing'|'google'|'email-password';email:string;firstTime?:boolean}
