import {betterAuth} from "better-auth";
import {db} from "@/server/db";
import {drizzleAdapter} from "better-auth/adapters/drizzle";
import {nextCookies} from "better-auth/next-js";
import {jwt} from "better-auth/plugins"

export const auth = betterAuth({
    database: drizzleAdapter(db, {
        provider: "pg", // or "mysql", "sqlite"
    }),
    emailAndPassword: {
        enabled: true,
    },
    plugins: [
        jwt({
            jwt: {
                expirationTime: "15m"
            }
        }),
        nextCookies()
    ]
});