"use client";

import Link from "next/link";
import {useRouter} from "nextjs-toploader/app";
import {Controller, useForm} from "react-hook-form";
import {zodResolver} from "@hookform/resolvers/zod";
import { Container, Loader2 } from "lucide-react";
import {
    Button,
    Card,
    FieldError,
    Input,
    Label,
    TextField,
    toast,
} from "@heroui/react";
import {loginSchema, LoginSchemaType} from "@/zod-schema/auth";
import {authClient} from "@/server/better-auth/auth-client";

export default function LoginForm() {
    const router = useRouter();

    const form = useForm<LoginSchemaType>({
        resolver: zodResolver(loginSchema),
        defaultValues: {
            email: "",
            password: "",
        },
        mode: "onTouched",
    });

    const {isSubmitting} = form.formState;

    const onSubmit = async (values: LoginSchemaType) => {
        const {error} = await authClient.signIn.email({
            email: values.email,
            password: values.password,
            callbackURL: "/dashboard",
        });

        if (error) {
            toast(error.message ?? "Invalid email or password", {
                variant: "danger",
            });
            return;
        }

        toast("Logged in successfully!", {
            variant: "success",
        });

        router.push("/dashboard");
        router.refresh();
    };

    return (
        <div className="min-h-screen flex items-center justify-center px-4 bg-background">
            <Card className="w-full max-w-md p-6">
                <Card.Header className="flex flex-col items-center space-y-1 text-center pb-6">
                    <div className="flex justify-center mb-2">
                        <div className="rounded-full bg-surface-secondary p-2.5">
                            <Container className="h-6 w-6 text-foreground"/>
                        </div>
                    </div>
                    <Card.Title className="text-2xl font-bold">Welcome back</Card.Title>
                    <Card.Description className="text-muted-foreground">
                        Sign in to manage your projects and container deployments
                    </Card.Description>
                </Card.Header>

                <form
                    onSubmit={form.handleSubmit(onSubmit)}
                    className="flex flex-col gap-4"
                    noValidate
                >
                    <Card.Content className="flex flex-col gap-4 p-0">
                        <Controller
                            control={form.control}
                            name="email"
                            render={({field, fieldState}) => (
                                <TextField
                                    isInvalid={fieldState.invalid}
                                    isRequired
                                    name={field.name}
                                    type="email"
                                    value={field.value}
                                    onBlur={field.onBlur}
                                    onChange={field.onChange}
                                >
                                    <Label htmlFor="login-email">Email</Label>
                                    <Input
                                        ref={field.ref}
                                        id="login-email"
                                        placeholder="you@example.com"
                                        autoComplete="email"
                                        variant={"secondary"}
                                    />
                                    {fieldState.error?.message && (
                                        <FieldError>{fieldState.error.message}</FieldError>
                                    )}
                                </TextField>
                            )}
                        />

                        <Controller
                            control={form.control}
                            name="password"
                            render={({field, fieldState}) => (
                                <TextField
                                    isInvalid={fieldState.invalid}
                                    isRequired
                                    name={field.name}
                                    type="password"
                                    value={field.value}
                                    onBlur={field.onBlur}
                                    onChange={field.onChange}
                                >
                                    <Label htmlFor="login-password">Password</Label>
                                    <Input
                                        ref={field.ref}
                                        variant={"secondary"}
                                        id="login-password"
                                        placeholder="••••••••"
                                        autoComplete="current-password"
                                    />
                                    {fieldState.error?.message && (
                                        <FieldError>{fieldState.error.message}</FieldError>
                                    )}
                                </TextField>
                            )}
                        />
                    </Card.Content>

                    <Card.Footer className="flex flex-col gap-4 p-0 pt-2">
                        <Button type="submit" className="w-full" isDisabled={isSubmitting}>
                            {isSubmitting && (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin"/>
                            )}
                            {isSubmitting ? "Logging in..." : "Log in"}
                        </Button>

                        <p className="text-sm text-center text-muted-foreground">
                            Don&apos;t have an account?{" "}
                            <Link
                                href="/auth/signup"
                                className="font-medium text-primary hover:underline"
                            >
                                Sign up
                            </Link>
                        </p>
                    </Card.Footer>
                </form>
            </Card>
        </div>
    );
}
