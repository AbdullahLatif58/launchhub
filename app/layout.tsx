import './globals.css';
import WorkspaceProvider from '../components/WorkspaceProvider';
import Shell from '../components/Shell';
export const metadata={title:{default:'LaunchHub | Product submissions',template:'%s | LaunchHub'},description:'Submit your product using saved browser recordings.',icons:{icon:'/favicon.svg'}};
export default function RootLayout({children}:{children:import('react').ReactNode}){return <html lang="en"><body><WorkspaceProvider><Shell>{children}</Shell></WorkspaceProvider></body></html>}
