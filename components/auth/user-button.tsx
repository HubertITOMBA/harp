"use client"
import { useState } from "react";
import { FaUser } from "react-icons/fa"
import { ExitIcon } from "@radix-ui/react-icons";
import { 
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { 
    Avatar,
    AvatarImage,
    AvatarFallback
 } from "@/components/ui/avatar";
import { useCurrentUser } from "@/hooks/use-current-user";
import { rolesStringIncludesAny } from "@/lib/user-roles";
import { LogoutButton } from '@/components/auth/logout-button';
import Link from "next/link";
import Image from "next/image";
import { Button } from "../ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";


export const UserButton = () => {
    const user = useCurrentUser();
    const [menuOpen, setMenuOpen] = useState(false);
    
    const firstInitial = user?.name?.charAt(0).toUpperCase() ?? 'U';
    const isPortalAdmin = rolesStringIncludesAny(user?.role ?? "", ["PORTAL_ADMIN"]);

    return (
       <div className="flex gap-2 items-center">
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <TooltipProvider delayDuration={200}>
              <Tooltip open={menuOpen ? false : undefined}>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <div
                      className="inline-flex cursor-pointer items-center rounded-full transition-shadow duration-200 hover:shadow-[0_0_0_3px_rgba(249,115,22,0.45)]"
                      aria-label="Menu utilisateur"
                    >
                      <Image src="/ressources/avatar.png" alt="" width={40} height={40} className="rounded-full"/>
                    </div>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="bottom">Menu utilisateur</TooltipContent>
              </Tooltip>
            </TooltipProvider>
             
        <DropdownMenuContent className='w-56 ' align='end' forceMount>
           <DropdownMenuLabel className='font-normal'>
            <div className='flex flex-col space-y-1'>
              <div className='text-sm font-medium leading-none'>
                {user?.name}
              </div>
              <div className='text-sm text-muted-foreground leading-none'>
                {user?.email}
              </div>
            </div>
           </DropdownMenuLabel>

          <DropdownMenuItem>
            <Link href='/user/profile' className='w-full hover:bg-orange-300'>
               Mon Profil
            </Link>
          </DropdownMenuItem>
         

          {isPortalAdmin && (
                <DropdownMenuItem>
                <Link href='/admin' className='w-full'>
                    Administration
                </Link>
                </DropdownMenuItem>
            )}

            <DropdownMenuItem className="hover:bg-orange-300">
               <LogoutButton>
                 Deconnexion
                 </LogoutButton>    
            </DropdownMenuItem>
        
        </DropdownMenuContent>
      </DropdownMenu>
    </div>  
    )

}
